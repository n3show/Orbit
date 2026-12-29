-- name: ListNodes :many
SELECT id, user_id, title, data, x, y, type_id
FROM nodes
WHERE user_id = $1
ORDER BY id;

-- name: GetNode :one
SELECT id, user_id, title, data, x, y, type_id
FROM nodes
WHERE user_id = $1 AND id = $2;

-- name: CreateNode :one
INSERT INTO nodes (user_id, type_id, title, data, x, y)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING id, user_id, title, data, x, y, type_id;

-- Fields that are NULL keep their current value. The type can be set to NULL, so
-- it changes only if set_type is true.
-- name: UpdateNode :one
UPDATE nodes
SET type_id = CASE WHEN sqlc.arg(set_type)::boolean THEN sqlc.narg(type_id) ELSE type_id END,
    title   = COALESCE(sqlc.narg(title), title),
    data    = COALESCE(sqlc.narg(data), data),
    x       = COALESCE(sqlc.narg(x), x),
    y       = COALESCE(sqlc.narg(y), y)
WHERE user_id = sqlc.arg(user_id) AND id = sqlc.arg(id)
RETURNING id, user_id, title, data, x, y, type_id;

-- Edges of the node are deleted by the foreign keys.
-- name: DeleteNode :execrows
DELETE FROM nodes
WHERE user_id = $1 AND id = $2;

-- Returns one row per edge, so a node linked twice appears twice.
-- name: ListNeighbors :many
SELECT edges.id AS edge_id,
       edges.label,
       (edges.source_id = sqlc.arg(node_id))::boolean AS outgoing,
       sqlc.embed(nodes)
FROM edges
JOIN nodes ON nodes.user_id = edges.user_id
    AND nodes.id = CASE WHEN edges.source_id = sqlc.arg(node_id) THEN edges.target_id ELSE edges.source_id END
WHERE edges.user_id = sqlc.arg(user_id)
    AND (edges.source_id = sqlc.arg(node_id) OR edges.target_id = sqlc.arg(node_id))
ORDER BY nodes.title, edges.id;
