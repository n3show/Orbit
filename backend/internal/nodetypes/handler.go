// Package nodetypes serves the node types API: the types that a user defines
// for their nodes.
package nodetypes

import (
	"errors"
	"net/http"
	"regexp"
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
	maxNameLen   = 50
	maxBodyBytes = 4096
)

var colorPattern = regexp.MustCompile(`^#[0-9a-f]{6}$`)

// Handler serves the node type endpoints. Its routes must be behind auth.RequireUser.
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
	r.Patch("/{id}", h.update)
	r.Delete("/{id}", h.delete)
}

type nodeType struct {
	ID    pgtype.UUID `json:"id"`
	Name  string      `json:"name"`
	Color string      `json:"color"`
	Shape string      `json:"shape"`
}

func toNodeType(t db.NodeType) nodeType {
	return nodeType{ID: t.ID, Name: t.Name, Color: t.Color, Shape: t.Shape}
}

// input is the body of POST and PATCH. Fields that were not sent are nil.
type input struct {
	Name  *string `json:"name"`
	Color *string `json:"color"`
	Shape *string `json:"shape"`
}

// validate checks the fields that were sent, trims the name and lowercases the
// color. It returns a message for the client, or "" if the input is valid.
func (in *input) validate() string {
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if n := utf8.RuneCountInString(name); n == 0 || n > maxNameLen {
			return "name must be 1 to 50 characters"
		}
		// PostgreSQL cannot store NUL in text.
		if strings.ContainsRune(name, 0) {
			return "name contains an invalid character"
		}
		in.Name = &name
	}
	if in.Color != nil {
		color := strings.ToLower(*in.Color)
		if !colorPattern.MatchString(color) {
			return "color must look like #1f4fbf"
		}
		in.Color = &color
	}
	if in.Shape != nil {
		switch *in.Shape {
		case "pill", "paper", "block", "dashed":
		default:
			return "shape must be pill, paper, block or dashed"
		}
	}
	return ""
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	rows, err := h.queries.ListNodeTypes(r.Context(), user.ID)
	if err != nil {
		httpjson.ServerError(w, r, "list node types", err)
		return
	}
	out := make([]nodeType, 0, len(rows))
	for _, row := range rows {
		out = append(out, toNodeType(row))
	}
	httpjson.Write(w, http.StatusOK, out)
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var in input
	if !httpjson.Read(w, r, maxBodyBytes, &in) {
		return
	}
	if in.Name == nil || in.Color == nil || in.Shape == nil {
		httpjson.Error(w, http.StatusBadRequest, "name, color and shape are required")
		return
	}
	if msg := in.validate(); msg != "" {
		httpjson.Error(w, http.StatusBadRequest, msg)
		return
	}
	user, _ := auth.UserFromContext(r.Context())
	row, err := h.queries.CreateNodeType(r.Context(), db.CreateNodeTypeParams{
		UserID: user.ID,
		Name:   *in.Name,
		Color:  *in.Color,
		Shape:  *in.Shape,
	})
	if err != nil {
		writeQueryError(w, r, "create node type", err)
		return
	}
	httpjson.Write(w, http.StatusCreated, toNodeType(row))
}

// update changes only the fields that were sent.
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
	params := db.UpdateNodeTypeParams{UserID: user.ID, ID: id}
	if in.Name != nil {
		params.Name = pgtype.Text{String: *in.Name, Valid: true}
	}
	if in.Color != nil {
		params.Color = pgtype.Text{String: *in.Color, Valid: true}
	}
	if in.Shape != nil {
		params.Shape = pgtype.Text{String: *in.Shape, Valid: true}
	}
	row, err := h.queries.UpdateNodeType(r.Context(), params)
	if err != nil {
		writeQueryError(w, r, "update node type", err)
		return
	}
	httpjson.Write(w, http.StatusOK, toNodeType(row))
}

// delete removes the type. Its nodes are kept, without a type.
func (h *Handler) delete(w http.ResponseWriter, r *http.Request) {
	id, ok := httpjson.PathID(w, r)
	if !ok {
		return
	}
	user, _ := auth.UserFromContext(r.Context())
	deleted, err := h.queries.DeleteNodeType(r.Context(), db.DeleteNodeTypeParams{UserID: user.ID, ID: id})
	if err == nil && deleted == 0 {
		err = pgx.ErrNoRows
	}
	if err != nil {
		writeQueryError(w, r, "delete node type", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// writeQueryError sends 404 for a missing type, which includes other users'
// types, and 409 for a name that the user already has.
func writeQueryError(w http.ResponseWriter, r *http.Request, action string, err error) {
	if errors.Is(err, pgx.ErrNoRows) {
		httpjson.Error(w, http.StatusNotFound, "type not found")
		return
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation
		httpjson.Error(w, http.StatusConflict, "you already have a type with this name")
		return
	}
	httpjson.ServerError(w, r, action, err)
}
