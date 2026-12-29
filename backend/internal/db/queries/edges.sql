-- name: ListEdges :many
SELECT id, user_id, source_id, target_id, label
FROM edges
WHERE user_id = $1
ORDER BY id;

-- The foreign keys reject the edge unless both nodes belong to user_id.
-- name: CreateEdge :one
INSERT INTO edges (user_id, source_id, target_id, label)
VALUES ($1, $2, $3, $4)
RETURNING id, user_id, source_id, target_id, label;

-- name: UpdateEdgeLabel :one
UPDATE edges
SET label = $3
WHERE user_id = $1 AND id = $2
RETURNING id, user_id, source_id, target_id, label;

-- name: DeleteEdge :execrows
DELETE FROM edges
WHERE user_id = $1 AND id = $2;
