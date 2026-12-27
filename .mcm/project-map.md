# Project Map

## Purpose
Orbit: a personal organizer and research app. Notes, people, jobs and accounts are nodes on a canvas, connected by labelled links. Web first, installable on mobile as a PWA.

## Structure (planned, create as needed)
- backend/cmd/api/main.go      Go entry point
- backend/internal/auth/       register, login, sessions
- backend/internal/nodes/      nodes, neighbors, search
- backend/internal/edges/      links between nodes
- backend/internal/db/         sqlc code and queries
- backend/migrations/          goose SQL migrations
- web/src/canvas/              React Flow canvas
- web/src/panel/               node editor side panel
- web/src/api/                 API client
- compose.yaml                 PostgreSQL for development

## Architecture and data flow
React + TypeScript + React Flow -> REST/JSON -> Go (chi, pgx, sqlc) -> PostgreSQL.

## Data model
- users(id, email, password_hash)
- nodes(id, user_id, type, title, data jsonb, x, y)
- edges(id, user_id, source_id, target_id, label)

IDs are UUIDs. Email is unique ignoring case. The database rejects an edge
unless both nodes belong to the edge's user.

## Build order
1. Backend skeleton and migrations  2. Auth  3. Nodes and edges API
4. Canvas  5. Search and focus mode  6. PWA  7. Encrypted password vault

## Build, run, and verify
- Run: see README.md (Windows PowerShell).
- Verify: `go -C backend vet ./...`, `go -C backend build ./...`, then GET /health.
- Environment: DATABASE_URL (required), HTTP_ADDR (default 127.0.0.1:8080).
