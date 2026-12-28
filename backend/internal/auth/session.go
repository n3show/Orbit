package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"orbit/backend/internal/db"
)

const (
	cookieName      = "orbit_session"
	sessionLifetime = 7 * 24 * time.Hour
)

// User is the authenticated user.
type User struct {
	ID    pgtype.UUID `json:"id"`
	Email string      `json:"email"`
}

type contextKey struct{}

type session struct {
	user      User
	tokenHash []byte
}

// UserFromContext returns the user that RequireUser stored in the request context.
func UserFromContext(ctx context.Context) (User, bool) {
	s, ok := ctx.Value(contextKey{}).(session)
	return s.user, ok
}

// RequireUser rejects requests that do not carry a valid session.
func (h *Handler) RequireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie(cookieName)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "not logged in")
			return
		}
		tokenHash := hashToken(cookie.Value)
		row, err := h.queries.GetSessionUser(r.Context(), tokenHash)
		if errors.Is(err, pgx.ErrNoRows) {
			h.clearCookie(w)
			writeError(w, http.StatusUnauthorized, "not logged in")
			return
		}
		if err != nil {
			serverError(w, "get session", err)
			return
		}
		s := session{user: User{ID: row.ID, Email: row.Email}, tokenHash: tokenHash}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), contextKey{}, s)))
	})
}

// startSession stores a new session and sends its token as a cookie.
func (h *Handler) startSession(w http.ResponseWriter, r *http.Request, userID pgtype.UUID) error {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return fmt.Errorf("generate token: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	expires := time.Now().Add(sessionLifetime)

	if err := h.queries.DeleteExpiredSessions(r.Context(), userID); err != nil {
		return fmt.Errorf("delete expired sessions: %w", err)
	}
	err := h.queries.CreateSession(r.Context(), db.CreateSessionParams{
		TokenHash: hashToken(token),
		UserID:    userID,
		ExpiresAt: pgtype.Timestamptz{Time: expires, Valid: true},
	})
	if err != nil {
		return fmt.Errorf("create session: %w", err)
	}
	http.SetCookie(w, h.cookie(token, int(sessionLifetime.Seconds())))
	return nil
}

func (h *Handler) clearCookie(w http.ResponseWriter) {
	http.SetCookie(w, h.cookie("", -1))
}

func (h *Handler) cookie(value string, maxAge int) *http.Cookie {
	return &http.Cookie{
		Name:     cookieName,
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   h.cookieSecure,
		SameSite: http.SameSiteLaxMode,
	}
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
