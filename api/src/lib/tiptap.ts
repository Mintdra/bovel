import { z } from 'zod';

export const FONT_FAMILIES = ['Georgia', 'Times New Roman', 'Arial', 'Courier New'] as const;
export const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '32px'] as const;
export const TEXT_ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const;

export type FontFamily = (typeof FONT_FAMILIES)[number];
export type FontSize = (typeof FONT_SIZES)[number];
export type TextAlign = (typeof TEXT_ALIGNMENTS)[number];

export interface TiptapMark {
  type: 'bold' | 'italic' | 'underline' | 'textStyle';
  attrs?: { fontFamily?: FontFamily | null; fontSize?: FontSize | null };
}

export interface TiptapTextNode {
  type: 'text';
  text: string;
  marks?: TiptapMark[];
}

export interface TiptapHardBreakNode {
  type: 'hardBreak';
}

export interface TiptapListItemNode {
  type: 'listItem';
  content: TiptapBlockNode[];
}

export interface TiptapParagraphNode {
  type: 'paragraph';
  attrs?: { textAlign?: TextAlign | null };
  content?: TiptapInlineNode[];
}

export interface TiptapHeadingNode {
  type: 'heading';
  attrs: { level: 1 | 2 | 3; textAlign?: TextAlign | null };
  content?: TiptapInlineNode[];
}

export interface TiptapBulletListNode {
  type: 'bulletList';
  content: TiptapListItemNode[];
}

export interface TiptapOrderedListNode {
  type: 'orderedList';
  attrs?: { start?: number; type?: '1' | 'a' | 'A' | 'i' | 'I' | null };
  content: TiptapListItemNode[];
}

export type TiptapInlineNode = TiptapTextNode | TiptapHardBreakNode;
export type TiptapBlockNode =
  TiptapParagraphNode | TiptapHeadingNode | TiptapBulletListNode | TiptapOrderedListNode;

export interface TiptapDoc {
  type: 'doc';
  content: TiptapBlockNode[];
}

export const EMPTY_TIPTAP_DOC: TiptapDoc = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

const textAlignSchema = z.enum(TEXT_ALIGNMENTS).nullable().optional();

const textStyleAttrsSchema = z
  .object({
    fontFamily: z.enum(FONT_FAMILIES).nullable().optional(),
    fontSize: z.enum(FONT_SIZES).nullable().optional(),
  })
  .strict()
  .refine(
    (attrs) =>
      (attrs.fontFamily !== undefined && attrs.fontFamily !== null) ||
      (attrs.fontSize !== undefined && attrs.fontSize !== null),
    { message: 'textStyle must set an allowed fontFamily or fontSize' },
  );

const markSchema: z.ZodTypeAny = z.union([
  z.object({ type: z.literal('bold') }).strict(),
  z.object({ type: z.literal('italic') }).strict(),
  z.object({ type: z.literal('underline') }).strict(),
  z.object({ type: z.literal('textStyle'), attrs: textStyleAttrsSchema }).strict(),
]);

const textNodeSchema: z.ZodTypeAny = z
  .object({
    type: z.literal('text'),
    text: z.string().min(1),
    marks: z.array(markSchema).optional(),
  })
  .strict();

const hardBreakNodeSchema: z.ZodTypeAny = z
  .object({
    type: z.literal('hardBreak'),
  })
  .strict();

const inlineNodeSchema: z.ZodTypeAny = z.lazy(() => z.union([textNodeSchema, hardBreakNodeSchema]));

const paragraphSchema: z.ZodTypeAny = z
  .object({
    type: z.literal('paragraph'),
    attrs: z.object({ textAlign: textAlignSchema }).strict().optional(),
    content: z.array(inlineNodeSchema).optional(),
  })
  .strict();

const headingSchema: z.ZodTypeAny = z
  .object({
    type: z.literal('heading'),
    attrs: z
      .object({
        level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        textAlign: textAlignSchema,
      })
      .strict(),
    content: z.array(inlineNodeSchema).optional(),
  })
  .strict();

const orderedListAttrsSchema = z
  .object({
    start: z.number().int().min(1).optional(),
    type: z.enum(['1', 'a', 'A', 'i', 'I']).nullable().optional(),
  })
  .strict();

const listItemSchema: z.ZodTypeAny = z.lazy(() =>
  z
    .object({
      type: z.literal('listItem'),
      content: z.array(blockNodeSchema).min(1),
    })
    .strict(),
);

const bulletListSchema: z.ZodTypeAny = z
  .object({
    type: z.literal('bulletList'),
    content: z.array(listItemSchema).min(1),
  })
  .strict();

const orderedListSchema: z.ZodTypeAny = z
  .object({
    type: z.literal('orderedList'),
    attrs: orderedListAttrsSchema.optional(),
    content: z.array(listItemSchema).min(1),
  })
  .strict();

const blockNodeSchema: z.ZodTypeAny = z.lazy(() =>
  z.union([paragraphSchema, headingSchema, bulletListSchema, orderedListSchema]),
);

export const tiptapDocSchema: z.ZodTypeAny = z
  .object({
    type: z.literal('doc'),
    content: z.array(blockNodeSchema),
  })
  .strict();

export function validateTiptapDoc(value: unknown): TiptapDoc {
  return tiptapDocSchema.parse(value) as TiptapDoc;
}

function inlineToPlainText(nodes: TiptapInlineNode[] | undefined): string {
  return (nodes ?? [])
    .map((node) => {
      if (node.type === 'hardBreak') {
        return '\n';
      }
      return node.text;
    })
    .join('');
}

function listItemToPlainText(item: TiptapListItemNode): string {
  return item.content
    .map((block) => {
      if (block.type === 'paragraph') {
        return inlineToPlainText(block.content);
      }
      if (block.type === 'heading') {
        return inlineToPlainText(block.content);
      }
      if (block.type === 'bulletList' || block.type === 'orderedList') {
        return block.content.map(listItemToPlainText).join('\n');
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

export function tiptapToPlainText(doc: TiptapDoc): string {
  return doc.content
    .map((block) => {
      if (block.type === 'paragraph') {
        return inlineToPlainText(block.content);
      }
      if (block.type === 'heading') {
        return inlineToPlainText(block.content);
      }
      if (block.type === 'bulletList') {
        return block.content.map((item) => `- ${listItemToPlainText(item)}`).join('\n');
      }
      if (block.type === 'orderedList') {
        const start = block.attrs?.start ?? 1;
        return block.content
          .map((item, index) => `${start + index}. ${listItemToPlainText(item)}`)
          .join('\n');
      }
      return '';
    })
    .join('\n\n')
    .trim();
}
