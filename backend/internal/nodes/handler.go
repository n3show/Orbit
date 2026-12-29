// Package nodes serves the nodes API: everything that a user puts on the canvas.
package nodes

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"orbit/backend/internal/auth"
	"orbit/backend/internal/db"
	"orbit/backend/internal/httpjson"
)

const (
	maxTitleLen  = 200
	maxBodyBytes = 1 << 20
)

// Handler serves the node endpoints. Its routes must be behind auth.RequireUser.
type Handler struct {
	queries *db.Queries
}

// NewHandler returns a Handler.
func NewHandler(queries *db.Queries) *Handler {
	return &Handler{queries: queries}
}

// Routes registers the endpoints on r.
func (h *Handler) Routes(r chi.Router) {
	r.Get("/", h.list)
	r.Post("/", h.create)
	r.Get("/{id}", h.get)
	r.Patch("/{id}", h.update)
	r.Delete("/{id}", h.delete)
	r.Get("/{id}/neighbors", h.neighbors)
}

type node struct {
	ID     pgtype.UUID     `json:"id"`
	TypeID pgtype.UUID     `json:"type_id"` // null if the node has no type
	Title  string          `json:"title"`
	Data   json.RawMessage `json:"data"`
	X      float64         `json:"x"`
	Y      float64         `json:"y"`
}

func toNode(n db.Node) node {
	return node{ID: n.ID, TypeID: n.TypeID, Title: n.Title, Data: n.Data, X: n.X, Y: n.Y}
}

// neighbor is one edge of a node together with the node at its other end.
type neighbor struct {
	EdgeID    pgtype.UUID `json:"edge_id"`
	Label     string      `json:"label"`
	Direction string      `json:"direction"` // "out" or "in", seen from the requested node
	Node      node        `json:"node"`
}

// input is the body of POST and PATCH. Fields that were not sent are nil.
type input struct {
	TypeID optionalID      `json:"type_id"`
	Title  *string         `json:"title"`
	Data   json.RawMessage `json:"data"`
	X      *float64        `json:"x"`
	Y      *float64        `json:"y"`
}

// optionalID tells a field that was not sent from one that was sent as null.
type optionalID struct {
	sent bool
	id   pgtype.UUID
}

func (o *optionalID) UnmarshalJSON(b []byte) error {
	o.sent = true
	return o.id.UnmarshalJSON(b)
}

// validate checks the fields that were sent and trims the title. It returns a
// message for the client, or "" if the input is valid.
func (in *input) validate() string {
	if in.Title != nil {
		title := strings.TrimSpace(*in.Title)
		if n := utf8.RuneCountInString(title); n == 0 || n > maxTitleLen {
			return "title must be 1 to 200 characters"
		}
		// PostgreSQL cannot store NUL in text.
		if strings.ContainsRune(title, 0) {
			return "title contains an invalid character"
		}
		in.Title = &title
	}
	// The decoder keeps the value without its surrounding whitespace.
	if in.Data != nil && in.Data[0] != '{' {
		return "data must be a JSON object"
	}
	return ""
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	rows, err := h.queries.ListNodes(r.Context(), user.ID)
	if err != nil {
		httpjson.ServerError(w, r, "list nodes", err)
		return
	}
	out := make([]node, 0, len(rows))
	for _, row := range rows {
		out = append(out, toNode(row))
	}
	httpjson.Write(w, http.StatusOK, out)
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	id, ok := httpjson.PathID(w, r)
	if !ok {
		return
	}
	user, _ := auth.UserFromContext(r.Context())
	row, err := h.queries.GetNode(r.Context(), db.GetNodeParams{UserID: user.ID, ID: id})
	if err != nil {
		writeQueryError(w, r, "get node", err)
		return
	}
	httpjson.Write(w, http.StatusOK, toNode(row))
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var in input
	if !httpjson.Read(w, r, maxBodyBytes, &in) {
		return
	}
	if in.Title == nil {
		httpjson.Error(w, http.StatusBadRequest, "title is required")
		return
	}
	if msg := in.validate(); msg != "" {
		httpjson.Error(w, http.StatusBadRequest, msg)
		return
	}

	user, _ := auth.UserFromContext(r.Context())
	params := db.CreateNodeParams{UserID: user.ID, TypeID: in.TypeID.id, Title: *in.Title, Data: in.Data}
	if params.Data == nil {
		params.Data = []byte("{}")
	}
	if in.X != nil {
		params.X = *in.X
	}
	if in.Y != nil {
		params.Y = *in.Y
	}
	row, err := h.queries.CreateNode(r.Context(), params)
	if err != nil {
		writeQueryError(w, r, "create node", err)
		return
	}
	httpjson.Write(w, http.StatusCreated, toNode(row))
}

// update changes only the fields that were sent. A sent data object replaces
// the stored one.
func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	id, ok := httpjson.PathID(w, r)
	if !ok {
		return
	}
	var in input
	if !httpjson.Read(w, r, maxBodyBytes, &in) {
		return
	}
	if msg := in.validate(); msg != "" {
		httpjson.Error(w, http.StatusBadRequest, msg)
		return
	}

	user, _ := auth.UserFromContext(r.Context())
	params := db.UpdateNodeParams{UserID: user.ID, ID: id, SetType: in.TypeID.sent, TypeID: in.TypeID.id, Data: in.Data}
	if in.Title != nil {
		params.Title = pgtype.Text{String: *in.Title, Valid: true}
	}
	if in.X != nil {
		params.X = pgtype.Float8{Float64: *in.X, Valid: true}
	}
	if in.Y != nil {
		params.Y = pgtype.Float8{Float64: *in.Y, Valid: true}
	}
	row, err := h.queries.UpdateNode(r.Context(), params)
	if err != nil {
		writeQueryError(w, r, "update node", err)
		return
	}
	httpjson.Write(w, http.StatusOK, toNode(row))
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) {
	id, ok := httpjson.PathID(w, r)
	if !ok {
		return
	}
	user, _ := auth.UserFromContext(r.Context())
	deleted, err := h.queries.DeleteNode(r.Context(), db.DeleteNodeParams{UserID: user.ID, ID: id})
	if err == nil && deleted == 0 {
		err = pgx.ErrNoRows
	}
	if err != nil {
		writeQueryError(w, r, "delete node", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) neighbors(w http.ResponseWriter, r *http.Request) {
	id, ok := httpjson.PathID(w, r)
	if !ok {
		return
	}
	user, _ := auth.UserFromContext(r.Context())
	// Tells a node without links apart from one that the user does not have.
	if _, err := h.queries.GetNode(r.Context(), db.GetNodeParams{UserID: user.ID, ID: id}); err != nil {
		writeQueryError(w, r, "get node", err)
		return
	}
	rows, err := h.queries.ListNeighbors(r.Context(), db.ListNeighborsParams{UserID: user.ID, NodeID: id})
	if err != nil {
		writeQueryError(w, r, "list neighbors", err)
		return
	}
	out := make([]neighbor, 0, len(rows))
	for _, row := range rows {
		direction := "in"
		if row.Outgoing {
			direction = "out"
		}
		out = append(out, neighbor{EdgeID: row.EdgeID, Label: row.Label, Direction: direction, Node: toNode(row.Node)})
	}
	httpjson.Write(w, http.StatusOK, out)
}

// writeQueryError sends 404 for a missing node or type, which includes those of
// other users, and 400 for data that is valid JSON but that jsonb cannot store.
func writeQueryError(w http.ResponseWriter, r *http.Request, action string, err error) {
	if errors.Is(err, pgx.ErrNoRows) {
		httpjson.Error(w, http.StatusNotFound, "node not found")
		return
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" { // foreign_key_violation
		httpjson.Error(w, http.StatusNotFound, "type not found")
		return
	}
	if errors.As(err, &pgErr) && strings.HasPrefix(pgErr.Code, "22") { // data_exception
		httpjson.Error(w, http.StatusBadRequest, "data contains a value that cannot be stored")
		return
	}
	httpjson.ServerError(w, r, action, err)
}
