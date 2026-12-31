CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE gutenberg_catalog (
  gutenberg_id integer PRIMARY KEY CHECK (gutenberg_id > 0),
  title text NOT NULL,
  authors text NOT NULL DEFAULT '',
  language text NOT NULL DEFAULT '',
  subjects text NOT NULL DEFAULT '',
  bookshelves text NOT NULL DEFAULT '',
  issued text NULL
);

CREATE INDEX gutenberg_catalog_title_trgm ON gutenberg_catalog USING gin (title gin_trgm_ops);
CREATE INDEX gutenberg_catalog_authors_trgm ON gutenberg_catalog USING gin (authors gin_trgm_ops);

CREATE TABLE catalog_meta (
  id integer PRIMARY KEY CHECK (id = 1),
  updated_at timestamptz NOT NULL,
  book_count integer NOT NULL CHECK (book_count >= 0)
);
