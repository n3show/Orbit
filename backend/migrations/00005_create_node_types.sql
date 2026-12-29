-- +goose Up
CREATE TABLE node_types (
    id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name    text NOT NULL,
    color   text NOT NULL,
    shape   text NOT NULL,
    -- Lets nodes require that a type belongs to the same user.
    UNIQUE (user_id, id)
);

CREATE UNIQUE INDEX node_types_user_name_key ON node_types (user_id, lower(name));

INSERT INTO node_types (user_id, name, color, shape)
SELECT users.id, defaults.name, defaults.color, defaults.shape
FROM users
CROSS JOIN (VALUES
    ('Person', '#b8336a', 'pill'),
    ('Note', '#ffe48f', 'paper'),
    ('Job', '#0f5e57', 'block'),
    ('Category', '#5a48b0', 'dashed')
) AS defaults (name, color, shape);

-- The API only ever stored the four types above. Any other value was written
-- directly to the database; keep it as a type too.
INSERT INTO node_types (user_id, name, color, shape)
SELECT DISTINCT ON (user_id, lower(type)) user_id, type, '#55627a', 'block'
FROM nodes
ON CONFLICT DO NOTHING;

ALTER TABLE nodes ADD COLUMN type_id uuid;

UPDATE nodes
SET type_id = node_types.id
FROM node_types
WHERE node_types.user_id = nodes.user_id AND lower(node_types.name) = lower(nodes.type);

ALTER TABLE nodes
    DROP COLUMN type,
    -- Deleting a type keeps its nodes, without a type.
    ADD FOREIGN KEY (user_id, type_id) REFERENCES node_types (user_id, id) ON DELETE SET NULL (type_id);

CREATE INDEX nodes_user_type_idx ON nodes (user_id, type_id);

-- +goose Down
-- Nodes without a type and nodes with a custom type become notes.
ALTER TABLE nodes ADD COLUMN type text NOT NULL DEFAULT 'note';

UPDATE nodes
SET type = lower(node_types.name)
FROM node_types
WHERE node_types.user_id = nodes.user_id AND node_types.id = nodes.type_id
    AND lower(node_types.name) IN ('person', 'note', 'job', 'category');

ALTER TABLE nodes
    ALTER COLUMN type DROP DEFAULT,
    DROP COLUMN type_id;

DROP TABLE node_types;
