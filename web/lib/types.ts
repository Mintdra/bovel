export interface User {
  id: string;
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

export interface LibraryBook {
  id: string;
  gutenbergId: number;
  title: string;
  authors: string[];
  language: string;
  format: 'epub' | 'txt';
  sourceMirror: string;
  importedAt: string;
}

export interface LibraryResponse {
  items: LibraryBook[];
  total: number;
  page: number;
  pageSize: number;
}
