ALTER TABLE books DROP CONSTRAINT IF EXISTS books_source_check;
ALTER TABLE books
  ADD CONSTRAINT books_source_check CHECK (source IN ('gutenberg', 'upload', 'authored'));

ALTER TABLE books ALTER COLUMN format DROP NOT NULL;
ALTER TABLE books ALTER COLUMN file_path DROP NOT NULL;

ALTER TABLE chapters ALTER COLUMN content_text DROP NOT NULL;
ALTER TABLE chapters ADD COLUMN content_json jsonb NULL;
