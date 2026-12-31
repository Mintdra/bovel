import path from 'node:path';
import AdmZip from 'adm-zip';
import { AppError } from '../lib/errors';
import type { BookFormat } from '../mirror/types';

export interface ParsedChapter {
  title: string;
  contentText: string;
}

export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParseError';
  }
}

export const MAX_UNZIPPED_EPUB_BYTES = 100 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, '');
}

export function htmlToText(html: string): string {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const withBreaks = withoutScripts
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr|section|article)>/gi, '\n');
  const plain = decodeEntities(stripTags(withBreaks));
  return plain
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

function cleanTextBlock(lines: string[]): string {
  const cleaned = lines
    .map((line) => line.replace(/[ \t]+$/g, '').trimEnd())
    .join('\n')
    .replace(/^\s+|\s+$/g, '')
    .replace(/\n{3,}/g, '\n\n');
  return cleaned;
}

function isContentsTitle(title: string): boolean {
  return /^(table of contents|contents)$/i.test(title.trim());
}

const TXT_HEADING =
  /^(chapter|part|prologue|epilogue)\s+([0-9]+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b[^\n]*$/i;

export function parseTxt(buffer: Buffer): ParsedChapter[] {
  let text = buffer
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n');
  const lines = text.split('\n');

  const startIndex = lines.findIndex((line) =>
    /^\*{3}\s*START OF (THE|THIS) PROJECT GUTENBERG EBOOK.*\*{3}\s*$/i.test(line.trim()),
  );
  if (startIndex >= 0) {
    text = lines.slice(startIndex + 1).join('\n');
  }

  const trimmedLines = text.split('\n');
  const endIndex = trimmedLines.findIndex((line) =>
    /^\*{3}\s*END OF (THE|THIS) PROJECT GUTENBERG EBOOK.*\*{3}\s*$/i.test(line.trim()),
  );
  if (endIndex >= 0) {
    text = trimmedLines.slice(0, endIndex).join('\n');
  }

  const finalLines = text.split('\n');
  const headings: Array<{ index: number; title: string }> = [];
  for (let i = 0; i < finalLines.length; i += 1) {
    const trimmed = finalLines[i].trim();
    if (TXT_HEADING.test(trimmed)) {
      headings.push({ index: i, title: trimmed });
    }
  }

  if (headings.length === 0) {
    const content = cleanTextBlock(finalLines);
    if (!content) {
      throw new ParseError('The text file is empty.');
    }
    return [{ title: 'Chapter 1', contentText: content }];
  }

  let chapters: ParsedChapter[] = [];
  for (let h = 0; h < headings.length; h += 1) {
    const heading = headings[h];
    const nextIndex = headings[h + 1]?.index ?? finalLines.length;
    const content = cleanTextBlock(finalLines.slice(heading.index + 1, nextIndex));
    if (isContentsTitle(heading.title)) {
      continue;
    }
    chapters.push({ title: heading.title, contentText: content });
  }

  const hasSubstantialChapter = chapters.some((chapter) => chapter.contentText.length >= 40);
  if (hasSubstantialChapter) {
    chapters = chapters.filter(
      (chapter) => chapter.contentText.length >= 40 && !isContentsTitle(chapter.title),
    );
  } else {
    chapters = chapters.filter((chapter) => chapter.contentText.length > 0);
  }

  if (chapters.length === 0) {
    const content = cleanTextBlock(finalLines);
    if (!content) {
      throw new ParseError('The text file is empty.');
    }
    return [{ title: 'Chapter 1', contentText: content }];
  }

  return chapters;
}

function resolveEntryPath(baseDir: string, href: string): string {
  const withoutFragment = decodeURIComponent(href.split('#')[0] ?? href);
  const joined = path.posix.normalize(path.posix.join(baseDir, withoutFragment));
  if (joined.startsWith('../') || joined.startsWith('/')) {
    throw new ParseError('Invalid path inside EPUB.');
  }
  return joined;
}

function getAttribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return match ? decodeEntities(match[1]) : null;
}

interface ManifestItem {
  id: string;
  href: string;
  mediaType: string;
  properties: string;
}

export function parseEpub(buffer: Buffer): ParsedChapter[] {
  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw new ParseError('The EPUB file could not be opened.');
  }

  const entries = zip.getEntries();
  let totalUncompressed = 0;
  for (const entry of entries) {
    totalUncompressed += entry.header.size;
    if (
      entry.header.size > MAX_UNZIPPED_EPUB_BYTES ||
      totalUncompressed > MAX_UNZIPPED_EPUB_BYTES
    ) {
      throw new AppError('FILE_TOO_LARGE', 'Unzipped EPUB is larger than 100 MB.');
    }
  }

  const byName = new Map(entries.map((entry) => [entry.entryName, entry]));
  const readEntry = (name: string): string | null => {
    const entry =
      byName.get(name) ??
      byName.get(decodeURIComponent(name)) ??
      [...byName.entries()].find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
    if (!entry) {
      return null;
    }
    return entry.getData().toString('utf8');
  };

  const container = readEntry('META-INF/container.xml');
  if (!container) {
    throw new ParseError('The EPUB is missing META-INF/container.xml.');
  }
  const opfPathMatch = /<rootfile\b[^>]*\bfull-path\s*=\s*"([^"]+)"/i.exec(container);
  if (!opfPathMatch) {
    throw new ParseError('The EPUB is missing its package document.');
  }
  const opfPath = resolveEntryPath('', decodeEntities(opfPathMatch[1]));
  const opfDir = path.posix.dirname(opfPath);
  const opf = readEntry(opfPath);
  if (!opf) {
    throw new ParseError('The EPUB package document could not be read.');
  }

  const manifest = new Map<string, ManifestItem>();
  for (const tag of opf.match(/<item\b[^>]*>/gi) ?? []) {
    const id = getAttribute(tag, 'id');
    const href = getAttribute(tag, 'href');
    const mediaType = getAttribute(tag, 'media-type') ?? '';
    const properties = getAttribute(tag, 'properties') ?? '';
    if (id && href) {
      manifest.set(id, { id, href, mediaType, properties });
    }
  }

  const spineIds = [...opf.matchAll(/<itemref\b[^>]*\bidref\s*=\s*"([^"]+)"/gi)].map(
    (match) => match[1],
  );

  const chapters: ParsedChapter[] = [];
  const fallbackParts: string[] = [];

  for (const spineId of spineIds) {
    const item = manifest.get(spineId);
    if (!item) {
      continue;
    }
    if (item.properties.split(/\s+/).includes('nav')) {
      continue;
    }
    const entryPath = resolveEntryPath(opfDir, item.href);
    const document = readEntry(entryPath);
    if (!document) {
      continue;
    }
    const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(document);
    const body = bodyMatch ? bodyMatch[1] : document;
    if (/epub:type\s*=\s*["'][^"']*\btoc\b/i.test(body)) {
      continue;
    }

    const docTitleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(document);
    const docTitle = docTitleMatch ? htmlToText(docTitleMatch[1]).replace(/\n+/g, ' ') : '';
    const headingMatches = [...body.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];

    if (headingMatches.length === 0) {
      const text = htmlToText(body);
      if (text) {
        fallbackParts.push(text);
        if (!isContentsTitle(docTitle)) {
          chapters.push({ title: docTitle || `Chapter ${chapters.length + 1}`, contentText: text });
        }
      }
      continue;
    }

    for (let h = 0; h < headingMatches.length; h += 1) {
      const match = headingMatches[h];
      const matchStart = match.index ?? 0;
      const matchEnd = matchStart + match[0].length;
      const nextStart = headingMatches[h + 1]?.index ?? body.length;
      const headingText = htmlToText(match[2]).replace(/\n+/g, ' ').trim();
      if (!headingText || isContentsTitle(headingText)) {
        continue;
      }
      const contentText = htmlToText(body.slice(matchEnd, nextStart));
      if (!contentText) {
        continue;
      }
      chapters.push({ title: headingText, contentText });
    }
  }

  if (chapters.length === 0) {
    const combined = fallbackParts.join('\n\n');
    if (combined) {
      return [{ title: 'Chapter 1', contentText: combined }];
    }
    throw new ParseError('No readable chapters were found in the EPUB.');
  }

  return chapters;
}

export function parseBook(format: BookFormat, buffer: Buffer): ParsedChapter[] {
  if (format === 'txt') {
    return parseTxt(buffer);
  }
  return parseEpub(buffer);
}
