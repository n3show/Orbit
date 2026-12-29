package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"

	"orbit/backend/internal/auth"
	"orbit/backend/internal/db"
	"orbit/backend/internal/edges"
	"orbit/backend/internal/nodes"
	"orbit/backend/internal/nodetypes"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	if err := godotenv.Load(); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("load .env: %w", err)
	}

	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		return errors.New("DATABASE_URL is not set")
	}
	addr := os.Getenv("HTTP_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	// Session cookies are HTTPS-only unless COOKIE_SECURE=false (local development).
	cookieSecure := true
	if v := os.Getenv("COOKIE_SECURE"); v != "" {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return fmt.Errorf("COOKIE_SECURE must be true or false: %w", err)
		}
		cookieSecure = b
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// The pool connects lazily, so the server starts even if the database is down.
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("configure database: %w", err)
	}
	defer pool.Close()

	srv := &http.Server{
		Addr:              addr,
		Handler:           newRouter(pool, cookieSecure),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.ListenAndServe() }()
	log.Printf("listening on %s", addr)

	select {
	case err := <-serveErr:
		return fmt.Errorf("serve: %w", err)
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdownCtx)
}

// newRouter wires all routes.
func newRouter(pool *pgxpool.Pool, cookieSecure bool) http.Handler {
	queries := db.New(pool)
	authHandler := auth.NewHandler(queries, cookieSecure)

	r := chi.NewRouter()
	r.Use(middleware.Logger, middleware.Recoverer)
	// Rejects state-changing requests that a browser sends from another origin.
	r.Use(http.NewCrossOriginProtection().Handler)
	r.Get("/health", health(pool))
	r.Route("/auth", authHandler.Routes)
	r.Group(func(r chi.Router) {
		r.Use(middleware.NoCache, authHandler.RequireUser)
		r.Route("/nodes", nodes.NewHandler(queries).Routes)
		r.Route("/node-types", nodetypes.NewHandler(queries).Routes)
		r.Route("/edges", edges.NewHandler(queries).Routes)
	})
	return r
}

// health reports whether the API can reach the database.
func health(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		status, code := "ok", http.StatusOK
		if err := pool.Ping(ctx); err != nil {
			log.Printf("health: database ping: %v", err)
			status, code = "unavailable", http.StatusServiceUnavailable
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(code)
		if err := json.NewEncoder(w).Encode(map[string]string{"status": status}); err != nil {
			log.Printf("health: write response: %v", err)
		}
	}
}
