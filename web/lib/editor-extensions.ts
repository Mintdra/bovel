import TextAlign from '@tiptap/extension-text-align';
import { FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import StarterKit from '@tiptap/starter-kit';

export const FONT_FAMILIES = ['Georgia', 'Times New Roman', 'Arial', 'Courier New'] as const;
export const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '32px'] as const;
export const TEXT_ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const;

export const EMPTY_DOC = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

export function createEditorExtensions() {
  return [
    StarterKit.configure({
      blockquote: false,
      code: false,
      codeBlock: false,
      horizontalRule: false,
      link: false,
      strike: false,
      heading: { levels: [1, 2, 3] },
    }),
    TextStyle,
    FontFamily,
    FontSize,
    TextAlign.configure({
      types: ['heading', 'paragraph'],
      alignments: [...TEXT_ALIGNMENTS],
    }),
  ];
}
