-- Registration, login and session lookup cannot filter by user_id: the user is
-- not known yet. They are keyed by email or by the secret session token.

-- name: CreateUser :one
INSERT INTO users (email, password_hash)
VALUES ($1, $2)
RETURNING id, email;

-- name: GetUserByEmail :one
SELECT id, email, password_hash
FROM users
WHERE lower(email) = lower(sqlc.arg(email));

-- name: CreateSession :exec
INSERT INTO sessions (token_hash, user_id, expires_at)
VALUES ($1, $2, $3);

-- name: GetSessionUser :one
SELECT users.id, users.email
FROM sessions
JOIN users ON users.id = sessions.user_id
WHERE sessions.token_hash = $1 AND sessions.expires_at > now();

-- name: DeleteSession :exec
DELETE FROM sessions
WHERE token_hash = $1 AND user_id = $2;

-- name: DeleteExpiredSessions :exec
DELETE FROM sessions
WHERE user_id = $1 AND expires_at <= now();
