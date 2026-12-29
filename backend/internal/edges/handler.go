// Package edges serves the edges API: labelled links between two nodes.
package edges

import (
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
	maxLabelLen  = 200
	maxBodyBytes = 4096
)

// Handler serves the edge endpoints. Its routes must be behind auth.RequireUser.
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

type edge struct {
	ID       pgtype.UUID `json:"id"`
	SourceID pgtype.UUID `json:"source_id"`
	TargetID pgtype.UUID `json:"target_id"`
	Label    string      `json:"label"`
}

func toEdge(e db.Edge) edge {
	return edge{ID: e.ID, SourceID: e.SourceID, TargetID: e.TargetID, Label: e.Label}
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	rows, err := h.queries.ListEdges(r.Context(), user.ID)
	if err != nil {
		httpjson.ServerError(w, r, "list edges", err)
		return
	}
	out := make([]edge, 0, len(rows))
	for _, row := range rows {
		out = append(out, toEdge(row))
	}
	httpjson.Write(w, http.StatusOK, out)
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var in struct {
		SourceID pgtype.UUID `json:"source_id"`
		TargetID pgtype.UUID `json:"target_id"`
		Label    string      `json:"label"`
	}
	if !httpjson.Read(w, r, maxBodyBytes, &in) {
		return
	}
	if !in.SourceID.Valid || !in.TargetID.Valid {
		httpjson.Error(w, http.StatusBadRequest, "source_id and target_id are required")
		return
	}
	label, ok := cleanLabel(w, in.Label)
	if !ok {
		return
	}

	user, _ := auth.UserFromContext(r.Context())
	row, err := h.queries.CreateEdge(r.Context(), db.CreateEdgeParams{
		UserID:   user.ID,
		SourceID: in.SourceID,
		TargetID: in.TargetID,
		Label:    label,
	})
	// The same answer for a missing node and for another user's node.
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" { // foreign_key_violation
		httpjson.Error(w, http.StatusNotFound, "source or target node not found")
		return
	}
	if err != nil {
		httpjson.ServerError(w, r, "create edge", err)
		return
	}
	httpjson.Write(w, http.StatusCreated, toEdge(row))
}

// update changes the label. The ends of an edge cannot change.
func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	id, ok := httpjson.PathID(w, r)
	if !ok {
		return
	}
	var in struct {
		Label *string `json:"label"`
	}
	if !httpjson.Read(w, r, maxBodyBytes, &in) {
		return
	}
	if in.Label == nil {
		httpjson.Error(w, http.StatusBadRequest, "label is required")
		return
	}
	label, ok := cleanLabel(w, *in.Label)
	if !ok {
		return
	}

	user, _ := auth.UserFromContext(r.Context())
	row, err := h.queries.UpdateEdgeLabel(r.Context(), db.UpdateEdgeLabelParams{UserID: user.ID, ID: id, Label: label})
	if errors.Is(err, pgx.ErrNoRows) {
		httpjson.Error(w, http.StatusNotFound, "edge not found")
		return
	}
	if err != nil {
		httpjson.ServerError(w, r, "update edge", err)
		return
	}
	httpjson.Write(w, http.StatusOK, toEdge(row))
}

// cleanLabel trims the label. If it is invalid, it writes the error response
// and returns false.
func cleanLabel(w http.ResponseWriter, label string) (string, bool) {
	label = strings.TrimSpace(label)
	if utf8.RuneCountInString(label) > maxLabelLen {
		httpjson.Error(w, http.StatusBadRequest, "label must be at most 200 characters")
		return "", false
	}
	// PostgreSQL cannot store NUL in text.
	if strings.ContainsRune(label, 0) {
		httpjson.Error(w, http.StatusBadRequest, "label contains an invalid character")
		return "", false
	}
	return label, true
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) {
	id, ok := httpjson.PathID(w, r)
	if !ok {
		return
	}
	user, _ := auth.UserFromContext(r.Context())
	deleted, err := h.queries.DeleteEdge(r.Context(), db.DeleteEdgeParams{UserID: user.ID, ID: id})
	if err != nil {
		httpjson.ServerError(w, r, "delete edge", err)
		return
	}
	if deleted == 0 {
		httpjson.Error(w, http.StatusNotFound, "edge not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
