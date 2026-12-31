import { FONT_FAMILIES, FONT_SIZES, TEXT_ALIGNMENTS } from '@/lib/editor-extensions';

interface MarkLike {
  type?: unknown;
  attrs?: Record<string, unknown>;
}

interface NodeLike {
  type?: unknown;
  attrs?: Record<string, unknown>;
  content?: unknown[];
  text?: unknown;
  marks?: unknown[];
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function allowedFontFamily(value: unknown): string | null {
  return typeof value === 'string' && (FONT_FAMILIES as readonly string[]).includes(value)
    ? value
    : null;
}

function allowedFontSize(value: unknown): string | null {
  return typeof value === 'string' && (FONT_SIZES as readonly string[]).includes(value)
    ? value
    : null;
}

function alignmentStyle(attrs: Record<string, unknown> | undefined): string {
  const align = attrs?.textAlign;
  if (typeof align === 'string' && (TEXT_ALIGNMENTS as readonly string[]).includes(align)) {
    return ` style="text-align: ${align}"`;
  }
  return '';
}

function renderMarks(text: string, marks: MarkLike[]): string {
  let html = escapeHtml(text);
  for (const mark of marks) {
    switch (mark.type) {
      case 'bold':
        html = `<strong>${html}</strong>`;
        break;
      case 'italic':
        html = `<em>${html}</em>`;
        break;
      case 'underline':
        html = `<u>${html}</u>`;
        break;
      case 'textStyle': {
        const attrs = mark.attrs ?? {};
        const styles: string[] = [];
        const fontFamily = allowedFontFamily(attrs.fontFamily);
        const fontSize = allowedFontSize(attrs.fontSize);
        if (fontFamily) styles.push(`font-family: ${fontFamily}`);
        if (fontSize) styles.push(`font-size: ${fontSize}`);
        if (styles.length > 0) {
          html = `<span style="${styles.join('; ')}">${html}</span>`;
        }
        break;
      }
      default:
        break;
    }
  }
  return html;
}

function renderInline(nodes: unknown[] | undefined): string {
  return (nodes ?? [])
    .map((raw) => {
      const node = raw as NodeLike;
      if (node.type === 'text') {
        const text = typeof node.text === 'string' ? node.text : '';
        const marks = (node.marks ?? []) as MarkLike[];
        return renderMarks(text, marks);
      }
      if (node.type === 'hardBreak') {
        return '<br>';
      }
      return '';
    })
    .join('');
}

function renderBlocks(nodes: unknown[] | undefined): string {
  return (nodes ?? [])
    .map((raw) => {
      const node = raw as NodeLike;
      switch (node.type) {
        case 'paragraph': {
          const inner = renderInline(node.content);
          return `<p${alignmentStyle(node.attrs)}>${inner || '<br>'}</p>`;
        }
        case 'heading': {
          const level = Number(node.attrs?.level);
          if (level !== 1 && level !== 2 && level !== 3) {
            return '';
          }
          return `<h${level}${alignmentStyle(node.attrs)}>${renderInline(node.content)}</h${level}>`;
        }
        case 'bulletList': {
          const items = (node.content ?? [])
            .map((item) => `<li>${renderBlocks((item as NodeLike).content)}</li>`)
            .join('');
          return `<ul>${items}</ul>`;
        }
        case 'orderedList': {
          const start = Number(node.attrs?.start);
          const startAttr =
            Number.isInteger(start) && start >= 1 && start !== 1 ? ` start="${start}"` : '';
          const items = (node.content ?? [])
            .map((item) => `<li>${renderBlocks((item as NodeLike).content)}</li>`)
            .join('');
          return `<ol${startAttr}>${items}</ol>`;
        }
        default:
          return '';
      }
    })
    .join('');
}

export function renderTiptapToHtml(doc: unknown): string {
  const root = doc as NodeLike | null;
  if (!root || root.type !== 'doc') {
    return '';
  }
  return renderBlocks(root.content);
}
