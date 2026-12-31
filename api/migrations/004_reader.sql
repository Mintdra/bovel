ALTER TABLE books ALTER COLUMN gutenberg_id DROP NOT NULL;
ALTER TABLE books
  ADD COLUMN source text NOT NULL DEFAULT 'gutenberg' CHECK (source IN ('gutenberg', 'upload'));
ALTER TABLE books ADD COLUMN original_filename text NULL;

CREATE TABLE chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_number integer NOT NULL CHECK (chapter_number > 0),
  title text NOT NULL,
  content_text text NOT NULL,
  UNIQUE (book_id, chapter_number)
);

CREATE TABLE reading_progress (
  user_id uuid NOT NULL REFERENCES users(id),
  book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_id uuid NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  scroll_fraction numeric(5, 4) NOT NULL DEFAULT 0 CHECK (scroll_fraction >= 0 AND scroll_fraction <= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, book_id)
);
