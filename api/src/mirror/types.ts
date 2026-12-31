export type BookFormat = 'epub' | 'txt';

export interface MirrorFile {
  bytes: Buffer;
  mirrorUrl: string;
}

export interface MirrorClient {
  fetchCatalogCsvGz(): Promise<MirrorFile>;
  fetchBookFile(gutenbergId: number, format: BookFormat): Promise<MirrorFile>;
}

export class MirrorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MirrorError';
  }
}
