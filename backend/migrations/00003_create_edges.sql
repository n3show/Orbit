-- +goose Up
CREATE TABLE edges (
    id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    source_id uuid NOT NULL,
    target_id uuid NOT NULL,
    label     text NOT NULL DEFAULT '',
    -- Both ends must be nodes owned by the edge's user.
    FOREIGN KEY (user_id, source_id) REFERENCES nodes (user_id, id) ON DELETE CASCADE,
    FOREIGN KEY (user_id, target_id) REFERENCES nodes (user_id, id) ON DELETE CASCADE
);

CREATE INDEX edges_user_source_idx ON edges (user_id, source_id);
CREATE INDEX edges_user_target_idx ON edges (user_id, target_id);

-- +goose Down
DROP TABLE edges;
