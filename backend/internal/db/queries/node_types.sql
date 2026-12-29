-- name: ListNodeTypes :many
SELECT id, user_id, name, color, shape
FROM node_types
WHERE user_id = $1
ORDER BY lower(name), id;

-- name: CreateNodeType :one
INSERT INTO node_types (user_id, name, color, shape)
VALUES ($1, $2, $3, $4)
RETURNING id, user_id, name, color, shape;

-- Fields that are NULL keep their current value.
-- name: UpdateNodeType :one
UPDATE node_types
SET name  = COALESCE(sqlc.narg(name), name),
    color = COALESCE(sqlc.narg(color), color),
    shape = COALESCE(sqlc.narg(shape), shape)
WHERE user_id = sqlc.arg(user_id) AND id = sqlc.arg(id)
RETURNING id, user_id, name, color, shape;

-- The foreign key keeps the nodes of this type, without a type.
-- name: DeleteNodeType :execrows
DELETE FROM node_types
WHERE user_id = $1 AND id = $2;
