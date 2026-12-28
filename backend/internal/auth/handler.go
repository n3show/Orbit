// Package auth handles registration, login and sessions.
package auth

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"net/mail"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"orbit/backend/internal/db"
)

const (
	minPasswordLen = 12
	maxPasswordLen = 128
	maxEmailLen    = 254
	maxBodyBytes   = 4096
)

// Handler serves the authentication endpoints.
type Handler struct {
	queries      *db.Queries
	cookieSecure bool
	// dummyHash is verified when an email is unknown, so that response time
	// does not reveal which emails have accounts.
	dummyHash string
}

// NewHandler returns a Handler. It panics if no random data is available.
func NewHandler(queries *db.Queries, cookieSecure bool) *Handler {
	dummy, err := hashPassword("dummy password for timing")
	if err != nil {
		panic(err)
	}
	return &Handler{queries: queries, cookieSecure: cookieSecure, dummyHash: dummy}
}

// Routes registers the endpoints on r.
func (h *Handler) Routes(r chi.Router) {
	r.Use(middleware.NoCache)
	r.Post("/register", h.register)
	r.Post("/login", h.login)
	r.Group(func(r chi.Router) {
		r.Use(h.RequireUser)
		r.Post("/logout", h.logout)
		r.Get("/me", h.me)
	})
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (h *Handler) register(w http.ResponseWriter, r *http.Request) {
	c, ok := readCredentials(w, r)
	if !ok {
		return
	}
	if addr, err := mail.ParseAddress(c.Email); err != nil || addr.Address != c.Email || len(c.Email) > maxEmailLen {
		writeError(w, http.StatusBadRequest, "invalid email")
		return
	}
	if n := utf8.RuneCountInString(c.Password); n < minPasswordLen || n > maxPasswordLen {
		writeError(w, http.StatusBadRequest, "password must be 12 to 128 characters")
		return
	}

	hash, err := hashPassword(c.Password)
	if err != nil {
		serverError(w, "hash password", err)
		return
	}
	row, err := h.queries.CreateUser(r.Context(), db.CreateUserParams{Email: c.Email, PasswordHash: hash})
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation
		writeError(w, http.StatusConflict, "email already registered")
		return
	}
	if err != nil {
		serverError(w, "create user", err)
		return
	}
	if err := h.startSession(w, r, row.ID); err != nil {
		serverError(w, "start session", err)
		return
	}
	writeJSON(w, http.StatusCreated, User{ID: row.ID, Email: row.Email})
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	c, ok := readCredentials(w, r)
	if !ok {
		return
	}
	if utf8.RuneCountInString(c.Password) > maxPasswordLen {
		writeError(w, http.StatusUnauthorized, "wrong email or password")
		return
	}

	user, err := h.queries.GetUserByEmail(r.Context(), c.Email)
	found := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		serverError(w, "get user", err)
		return
	}
	hash := h.dummyHash
	if found {
		hash = user.PasswordHash
	}
	match, err := verifyPassword(c.Password, hash)
	if err != nil {
		serverError(w, "verify password", err)
		return
	}
	if !found || !match {
		writeError(w, http.StatusUnauthorized, "wrong email or password")
		return
	}
	if err := h.startSession(w, r, user.ID); err != nil {
		serverError(w, "start session", err)
		return
	}
	writeJSON(w, http.StatusOK, User{ID: user.ID, Email: user.Email})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	s := r.Context().Value(contextKey{}).(session)
	err := h.queries.DeleteSession(r.Context(), db.DeleteSessionParams{TokenHash: s.tokenHash, UserID: s.user.ID})
	if err != nil {
		serverError(w, "delete session", err)
		return
	}
	h.clearCookie(w)
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	user, _ := UserFromContext(r.Context())
	writeJSON(w, http.StatusOK, user)
}

// readCredentials decodes the JSON body. It writes the error response itself.
func readCredentials(w http.ResponseWriter, r *http.Request) (credentials, bool) {
	var c credentials
	if mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mediaType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
		return c, false
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&c); err != nil || dec.Decode(&struct{}{}) != io.EOF {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return c, false
	}
	c.Email = strings.TrimSpace(c.Email)
	return c, true
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("auth: write response: %v", err)
	}
}

func writeError(w http.ResponseWriter, code int, message string) {
	writeJSON(w, code, map[string]string{"error": message})
}

func serverError(w http.ResponseWriter, action string, err error) {
	log.Printf("auth: %s: %v", action, err)
	writeError(w, http.StatusInternalServerError, "internal error")
}
