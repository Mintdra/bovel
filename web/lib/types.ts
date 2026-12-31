export interface User {
  id: string;
  email?: string | null;
  displayName: string;
}

export interface CatalogStatus {
  loaded: boolean;
  loading: boolean;
  refreshing: boolean;
  updatedAt: string | null;
  bookCount: number;
  lastError: string | null;
}

export interface SearchResultItem {
  gutenbergId: number;
  title: string;
  authors: string[];
  language: string;
  inLibrary: boolean;
  libraryBookId: string | null;
}

export interface SearchResponse {
  items: SearchResultItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ReadingProgress {
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  scrollFraction: number;
  updatedAt: string;
}

export interface LibraryBook {
  id: string;
  gutenbergId: number | null;
  title: string;
  authors: string[];
  language: string;
  format: 'epub' | 'txt' | null;
  source: 'gutenberg' | 'upload' | 'authored';
  sourceMirror: string;
  importedAt: string;
  chapterCount?: number;
  progress?: ReadingProgress | null;
}

export interface LibraryResponse {
  items: LibraryBook[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ChapterSummary {
  id: string;
  number: number;
  title: string;
}

export interface ChapterContent extends ChapterSummary {
  content: string;
  contentJson: unknown | null;
}

export interface BookOutline {
  book: LibraryBook;
  chapters: ChapterSummary[];
}

export interface WritingBook {
  id: string;
  title: string;
  chapterCount: number;
  createdAt: string;
}

export interface WritingChapterSummary {
  id: string;
  number: number;
  title: string;
}

export interface WritingChapter extends WritingChapterSummary {
  contentJson: unknown;
}

export interface WritingBookOutline {
  book: WritingBook;
  chapters: WritingChapterSummary[];
}
