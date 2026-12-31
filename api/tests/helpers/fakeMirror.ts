import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  type BookFormat,
  type MirrorClient,
  MirrorError,
  type MirrorFile,
} from '../../src/mirror/types';

const fixturesDir = path.resolve(__dirname, '../fixtures');

export interface FakeMirrorOptions {
  catalogCsv?: string | Buffer;
  epub?: Buffer;
  txt?: Buffer;
  failCatalog?: boolean;
  failEpub?: boolean;
  failTxt?: boolean;
  mirrorUrl?: string;
}

export interface FakeMirror extends MirrorClient {
  calls: {
    catalog: number;
    books: Array<{ gutenbergId: number; format: BookFormat }>;
  };
}

export function createFakeMirror(options: FakeMirrorOptions = {}): FakeMirror {
  const calls: FakeMirror['calls'] = { catalog: 0, books: [] };
  const mirrorUrl = options.mirrorUrl ?? 'https://gutenberg.pglaf.org';

  return {
    calls,
    async fetchCatalogCsvGz(): Promise<MirrorFile> {
      calls.catalog += 1;
      if (options.failCatalog) {
        throw new MirrorError('Catalog mirror unreachable');
      }
      const csv = options.catalogCsv ?? fs.readFileSync(path.join(fixturesDir, 'catalog.csv'));
      return { bytes: gzipSync(csv), mirrorUrl };
    },
    async fetchBookFile(gutenbergId: number, format: BookFormat): Promise<MirrorFile> {
      calls.books.push({ gutenbergId, format });
      if (format === 'epub' && options.failEpub) {
        throw new MirrorError('EPUB not available');
      }
      if (format === 'txt' && options.failTxt) {
        throw new MirrorError('TXT not available');
      }
      const bytes =
        format === 'epub'
          ? (options.epub ?? fs.readFileSync(path.join(fixturesDir, 'book.epub')))
          : (options.txt ?? fs.readFileSync(path.join(fixturesDir, 'book.txt')));
      return { bytes, mirrorUrl };
    },
  };
}
