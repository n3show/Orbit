-- +goose Up
CREATE TABLE nodes (
    id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    type    text NOT NULL,
    title   text NOT NULL,
    data    jsonb NOT NULL DEFAULT '{}'::jsonb,
    x       double precision NOT NULL DEFAULT 0,
    y       double precision NOT NULL DEFAULT 0,
    -- Lets edges require that a node belongs to the same user.
    UNIQUE (user_id, id)
);

-- +goose Down
DROP TABLE nodes;
