import { describe, expect, it } from 'vitest';
import { createHttpMirrorClient } from '../src/mirror/client';
import { MirrorError } from '../src/mirror/types';

function response(body: string | Buffer, status = 200): Response {
  return new Response(body, { status });
}

describe('HTTP mirror client', () => {
  it('tries mirrors in order and falls back on failure', async () => {
    const requested: string[] = [];
    const client = createHttpMirrorClient({
      mirrorUrls: ['https://mirror-one.test', 'https://mirror-two.test'],
      catalogTimeoutMs: 1000,
      bookTimeoutMs: 1000,
      fetchImpl: (async (input: Parameters<typeof fetch>[0]) => {
        const url = String(input);
        requested.push(url);
        if (url.startsWith('https://mirror-one.test')) {
          return response('missing', 404);
        }
        return response('book-bytes');
      }) as typeof fetch,
    });

    const file = await client.fetchBookFile(1342, 'epub');

    expect(file.mirrorUrl).toBe('https://mirror-two.test');
    expect(file.bytes.toString()).toBe('book-bytes');
    expect(requested).toEqual([
      'https://mirror-one.test/cache/epub/1342/pg1342.epub',
      'https://mirror-two.test/cache/epub/1342/pg1342.epub',
    ]);
  });

  it('uses the catalog path and TXT book path', async () => {
    const requested: string[] = [];
    const client = createHttpMirrorClient({
      mirrorUrls: ['https://mirror.test'],
      catalogTimeoutMs: 1000,
      bookTimeoutMs: 1000,
      fetchImpl: (async (input: Parameters<typeof fetch>[0]) => {
        requested.push(String(input));
        return response('bytes');
      }) as typeof fetch,
    });

    await client.fetchCatalogCsvGz();
    await client.fetchBookFile(1342, 'txt');

    expect(requested).toEqual([
      'https://mirror.test/cache/epub/feeds/pg_catalog.csv.gz',
      'https://mirror.test/cache/epub/1342/pg1342.txt',
    ]);
  });

  it('never requests gutenberg.org', async () => {
    let calls = 0;
    const client = createHttpMirrorClient({
      mirrorUrls: ['https://www.gutenberg.org'],
      catalogTimeoutMs: 1000,
      bookTimeoutMs: 1000,
      fetchImpl: (async () => {
        calls += 1;
        return response('bytes');
      }) as typeof fetch,
    });

    await expect(client.fetchCatalogCsvGz()).rejects.toBeInstanceOf(MirrorError);
    expect(calls).toBe(0);
  });

  it('keeps trying after a timeout-style failure', async () => {
    const client = createHttpMirrorClient({
      mirrorUrls: ['https://bad.test', 'https://good.test'],
      catalogTimeoutMs: 1000,
      bookTimeoutMs: 1000,
      fetchImpl: (async (input: Parameters<typeof fetch>[0]) => {
        if (String(input).startsWith('https://bad.test')) {
          throw new DOMException('The operation timed out.', 'TimeoutError');
        }
        return response('ok');
      }) as typeof fetch,
    });

    const file = await client.fetchCatalogCsvGz();
    expect(file.bytes.toString()).toBe('ok');
    expect(file.mirrorUrl).toBe('https://good.test');
  });
});
