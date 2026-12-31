CREATE TABLE books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  gutenberg_id integer NOT NULL,
  title text NOT NULL,
  authors text NOT NULL DEFAULT '',
  language text NOT NULL DEFAULT '',
  format text NOT NULL CHECK (format IN ('epub', 'txt')),
  source_mirror text NOT NULL,
  file_path text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, gutenberg_id)
);

CREATE INDEX books_user_imported_idx ON books (user_id, imported_at DESC);
