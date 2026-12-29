# Project Map

## Purpose
Orbit: a personal organizer and research app. Notes, people, jobs and accounts are nodes on a canvas, connected by labelled links. Web first, installable on mobile as a PWA.

## Structure (planned, create as needed)
- backend/cmd/api/main.go      Go entry point
- backend/internal/auth/       register, login, sessions
- backend/internal/nodes/      nodes, neighbors, search
- backend/internal/edges/      links between nodes
- backend/internal/httpjson/   JSON request and response helpers for nodes and edges
- backend/internal/db/         sqlc code and queries
- backend/migrations/          goose SQL migrations
- web/src/App.tsx              session state: login screen or canvas
- web/src/canvas/              React Flow canvas
- web/src/panel/               node editor side panel
- web/src/api/                 API client
- compose.yaml                 PostgreSQL for development

## Architecture and data flow
React + TypeScript + React Flow -> REST/JSON -> Go (chi, pgx, sqlc) -> PostgreSQL.

## Data model
- users(id, email, password_hash)
- sessions(token_hash, user_id, created_at, expires_at)
- nodes(id, user_id, type, title, data jsonb, x, y)
- edges(id, user_id, source_id, target_id, label)

IDs are UUIDs. Email is unique ignoring case. The database rejects an edge
unless both nodes belong to the edge's user.

## Auth
- POST /auth/register, /auth/login, /auth/logout; GET /auth/me.
- Argon2id password hashes. Sessions last 7 days in an HttpOnly, SameSite=Lax
  cookie; the database stores only a SHA-256 of the token.
- Protect routes with `RequireUser`; read the user with `auth.UserFromContext`.
- Cross-origin state-changing browser requests are rejected.
- SQL lives in backend/internal/db/queries/. After editing it or adding a
  migration, run `sqlc generate` in backend/ (sqlc v1.32.0).

## Nodes and edges API
All routes require login. Another user's data answers 404, like missing data.
- GET, POST /nodes; GET, PATCH, DELETE /nodes/{id}. Types: person, note, job,
  category (checked in Go). PATCH changes only the sent fields; `data` is
  replaced as a whole.
- GET /nodes/{id}/neighbors: one entry per edge, with `edge_id`, `label`,
  `direction` ("out" or "in") and `node`.
- GET, POST /edges; DELETE /edges/{id}. `label` is optional.

## Web app
- Vite dev server on http://localhost:5173 proxies /auth, /nodes and /edges to
  127.0.0.1:8080, so requests are same-origin and need no CORS.
- web/src/api/client.ts is the only place that calls fetch. It throws `ApiError`
  with the HTTP status (0 if there was no usable answer). A 401 on the canvas
  returns to the login screen.
- Adding, linking and deleting change the canvas only after the API confirms.
  Moves show at once; `PositionSaver` saves them one at a time per node and
  puts the node back if the save fails.
- React Flow 13 keeps its CSS in the `xyflow` layer; base styles are in the
  `base` layer below it.

## Build order
1. Backend skeleton and migrations  2. Auth  3. Nodes and edges API
4. Canvas  5. Search and focus mode  6. PWA  7. Encrypted password vault

## Build, run, and verify
- Run: see README.md (Windows PowerShell).
- Verify: `go -C backend vet ./...`, `go -C backend build ./...`,
  `go -C backend test ./...`, scripts/test-auth.ps1, scripts/test-nodes.ps1,
  then GET /health.
- Verify web: `npm.cmd --prefix web test`, `npm.cmd --prefix web run build`.
- Database tests in backend/cmd/api run only if TEST_DATABASE_URL points to a
  migrated database; they delete the users they create.
- Environment: DATABASE_URL (required), HTTP_ADDR (default 127.0.0.1:8080),
  COOKIE_SECURE (default true; false for local HTTP testing).
