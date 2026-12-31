CREATE TABLE users (
  id uuid PRIMARY KEY,
  display_name text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  disabled_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO users (id, display_name, is_default)
VALUES ('00000000-0000-4000-8000-000000000001', 'Local Reader', true)
ON CONFLICT (id) DO NOTHING;
