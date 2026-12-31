import { type BookFormat, type MirrorClient, MirrorError, type MirrorFile } from './types';

export interface HttpMirrorOptions {
  mirrorUrls: string[];
  catalogTimeoutMs: number;
  bookTimeoutMs: number;
  fetchImpl?: typeof fetch;
}

function isForbiddenMirror(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return hostname === 'gutenberg.org' || hostname.endsWith('.gutenberg.org');
  } catch {
    return true;
  }
}

export function createHttpMirrorClient(options: HttpMirrorOptions): MirrorClient {
  const doFetch = options.fetchImpl ?? fetch;
  const mirrors = options.mirrorUrls.filter((url) => !isForbiddenMirror(url));

  async function fetchFromMirrors(filePath: string, timeoutMs: number): Promise<MirrorFile> {
    if (mirrors.length === 0) {
      throw new MirrorError('No allowed Gutenberg mirror is configured.');
    }

    const failures: string[] = [];
    for (const mirrorUrl of mirrors) {
      const url = `${mirrorUrl}${filePath}`;
      try {
        const response = await doFetch(url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!response.ok) {
          failures.push(`${url} returned ${response.status}`);
          continue;
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        return { bytes, mirrorUrl };
      } catch (error) {
        failures.push(`${url}: ${error instanceof Error ? error.message : 'unknown error'}`);
      }
    }

    throw new MirrorError(`Could not download ${filePath}. ${failures.join(' | ')}`);
  }

  return {
    fetchCatalogCsvGz() {
      return fetchFromMirrors('/cache/epub/feeds/pg_catalog.csv.gz', options.catalogTimeoutMs);
    },
    fetchBookFile(gutenbergId: number, format: BookFormat) {
      return fetchFromMirrors(
        `/cache/epub/${gutenbergId}/pg${gutenbergId}.${format}`,
        options.bookTimeoutMs,
      );
    },
  };
}
