import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import { AppError } from '../src/lib/errors';
import { ParseError, parseEpub, parseTxt } from '../src/services/parse';

const fixtures = path.join(__dirname, 'fixtures');

describe('book parsing', () => {
  it('parses real Project Gutenberg TXT, strips markers, and finds chapters', () => {
    const chapters = parseTxt(fs.readFileSync(path.join(fixtures, 'real/pg1342.txt')));

    expect(chapters.length).toBeGreaterThanOrEqual(60);
    expect(chapters[0].contentText).toContain('truth universally acknowledged');
    expect(chapters[0].contentText).not.toContain('*** START OF');
    const allText = chapters.map((chapter) => chapter.contentText).join('\n');
    expect(allText).not.toContain('END OF THE PROJECT GUTENBERG EBOOK');
  });

  it('parses real Project Gutenberg EPUB and finds chapter content', () => {
    const chapters = parseEpub(fs.readFileSync(path.join(fixtures, 'real/pg1342.epub')));

    expect(chapters.length).toBeGreaterThan(10);
    const chapterOne = chapters.find((chapter) =>
      chapter.contentText.includes('truth universally acknowledged'),
    );
    expect(chapterOne).toBeDefined();
    expect(chapters.some((chapter) => /^table of contents$/i.test(chapter.title))).toBe(false);
  });

  it('parses TXT webnovel sample, ignores TOC entries, and splits chapters', () => {
    const chapters = parseTxt(fs.readFileSync(path.join(fixtures, 'webnovel-toc.txt')));

    expect(chapters.map((chapter) => chapter.title)).toEqual([
      'Chapter 1 The Letter',
      'Chapter 2 The Storm',
      'Chapter 3 The Harbor',
    ]);
    expect(chapters[0].contentText).toContain('grandmother');
    expect(chapters.every((chapter) => !/table of contents/i.test(chapter.title))).toBe(true);
  });

  it('parses EPUB webnovel sample, ignores nav and contents documents', () => {
    const chapters = parseEpub(fs.readFileSync(path.join(fixtures, 'webnovel-toc.epub')));

    expect(chapters.map((chapter) => chapter.title)).toEqual([
      'Chapter 1 The Letter',
      'Chapter 2 The Storm',
      'Chapter 3 The Harbor',
    ]);
    expect(chapters[0].contentText).toContain('grandmother');
  });

  it('falls back to a single chapter when TXT has no headings', () => {
    const chapters = parseTxt(Buffer.from('Just a short story with no chapter headings.\n'));

    expect(chapters).toHaveLength(1);
    expect(chapters[0].title).toBe('Chapter 1');
    expect(chapters[0].contentText).toContain('short story');
  });

  it('rejects empty TXT files', () => {
    expect(() => parseTxt(Buffer.from('   \n\n  '))).toThrow(ParseError);
  });

  it('rejects an EPUB whose unzipped contents exceed 100 MB', () => {
    const zip = new AdmZip();
    zip.addFile('big.bin', Buffer.alloc(101 * 1024 * 1024));
    const buffer = zip.toBuffer();

    expect(() => parseEpub(buffer)).toThrow(AppError);
    try {
      parseEpub(buffer);
    } catch (error) {
      expect((error as AppError).code).toBe('FILE_TOO_LARGE');
    }
  });
});
