// Package httpjson reads and writes the JSON bodies of the nodes, node types and edges APIs.
package httpjson

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Read decodes a JSON body of at most maxBytes into v. If that fails, it writes
// the error response and returns false.
func Read(w http.ResponseWriter, r *http.Request, maxBytes int64, v any) bool {
	if mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mediaType != "application/json" {
		Error(w, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
		return false
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBytes))
	dec.DisallowUnknownFields()
	err := dec.Decode(v)
	if err == nil {
		// The body must hold exactly one JSON value.
		if err = dec.Decode(&struct{}{}); err == io.EOF {
			return true
		}
	}
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		Error(w, http.StatusRequestEntityTooLarge, "request body is too large")
		return false
	}
	Error(w, http.StatusBadRequest, "invalid JSON body")
	return false
}

// PathID parses the {id} URL parameter. If that fails, it writes the error
// response and returns false.
func PathID(w http.ResponseWriter, r *http.Request) (pgtype.UUID, bool) {
	var id pgtype.UUID
	if err := id.Scan(chi.URLParam(r, "id")); err != nil {
		Error(w, http.StatusBadRequest, "invalid id")
		return id, false
	}
	return id, true
}

// Write sends v as JSON.
func Write(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("write response: %v", err)
	}
}

// Error sends {"error": message}.
func Error(w http.ResponseWriter, code int, message string) {
	Write(w, code, map[string]string{"error": message})
}

// ServerError logs err and sends a 500 without details.
func ServerError(w http.ResponseWriter, r *http.Request, action string, err error) {
	log.Printf("%s %s: %s: %v", r.Method, r.URL.Path, action, err)
	Error(w, http.StatusInternalServerError, "internal error")
}
