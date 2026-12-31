import { describe, expect, it } from 'vitest';
import { renderTiptapToHtml } from '../lib/render-tiptap';

const fullDoc = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 1, textAlign: 'center' },
      content: [{ type: 'text', text: 'Heading <One>' }],
    },
    {
      type: 'paragraph',
      attrs: { textAlign: 'justify' },
      content: [
        { type: 'text', text: 'Bold', marks: [{ type: 'bold' }] },
        { type: 'text', text: ' Italic', marks: [{ type: 'italic' }] },
        { type: 'text', text: ' Under', marks: [{ type: 'underline' }] },
        {
          type: 'text',
          text: ' Georgia',
          marks: [{ type: 'textStyle', attrs: { fontFamily: 'Georgia', fontSize: null } }],
        },
        {
          type: 'text',
          text: ' 16px',
          marks: [{ type: 'textStyle', attrs: { fontFamily: null, fontSize: '16px' } }],
        },
        {
          type: 'text',
          text: ' bad',
          marks: [{ type: 'textStyle', attrs: { fontFamily: 'Comic Sans MS', fontSize: '99px' } }],
        },
        { type: 'hardBreak' },
        { type: 'text', text: 'Next line' },
      ],
    },
    {
      type: 'heading',
      attrs: { level: 2, textAlign: 'left' },
      content: [{ type: 'text', text: 'Heading two' }],
    },
    {
      type: 'heading',
      attrs: { level: 3, textAlign: 'right' },
      content: [{ type: 'text', text: 'Heading three' }],
    },
    {
      type: 'bulletList',
      content: [],
    },
    {
      type: 'orderedList',
      attrs: { start: 1, type: null },
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }],
        },
      ],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bullet' }] }],
        },
      ],
    },
  ],
};

describe('renderTiptapToHtml', () => {
  it('renders every toolbar format safely and drops disallowed values', () => {
    const html = renderTiptapToHtml(fullDoc);

    expect(html).toContain('<h1 style="text-align: center">Heading &lt;One&gt;</h1>');
    expect(html).toContain('<p style="text-align: justify">');
    expect(html).toContain('<strong>Bold</strong>');
    expect(html).toContain('<em> Italic</em>');
    expect(html).toContain('<u> Under</u>');
    expect(html).toContain('<span style="font-family: Georgia"> Georgia</span>');
    expect(html).toContain('<span style="font-size: 16px"> 16px</span>');
    expect(html).not.toContain('Comic Sans MS');
    expect(html).not.toContain('99px');
    expect(html).toContain('<br>Next line');
    expect(html).toContain('<h2 style="text-align: left">Heading two</h2>');
    expect(html).toContain('<h3 style="text-align: right">Heading three</h3>');
    expect(html).toContain('<ol><li><p>First</p></li></ol>');
    expect(html).toContain('<ul><li><p>Bullet</p></li></ul>');
    expect(html).not.toContain('<script');
  });

  it('ignores unknown nodes and non-doc input', () => {
    expect(
      renderTiptapToHtml({
        type: 'doc',
        content: [{ type: 'script', content: [] }],
      }),
    ).toBe('');
    expect(renderTiptapToHtml(null)).toBe('');
  });
});
