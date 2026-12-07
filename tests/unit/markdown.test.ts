import { describe, expect, it } from 'vitest';
import { toMarkdown } from '../../src/content/markdown-export.js';
import { fromMarkdown } from '../../src/content/markdown-import.js';
import { renderDocument } from '../../src/content/render.js';
import { renderLabels } from '../../src/content/labels.js';
import type { DocNode } from '../../src/content/types.js';

const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });
const text = (value: string, ...marks: string[]): DocNode =>
  marks.length
    ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) }
    : { type: 'text', text: value };
const p = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const render = (node: DocNode) => renderDocument(node, { labels: renderLabels('en') }).html;

/** The full range of blocks the editor can make. */
const SAMPLE = doc(
  { type: 'heading', attrs: { level: 2 }, content: [text('Getting started')] },
  p(
    text('Some '),
    text('bold', 'bold'),
    text(', '),
    text('italic', 'italic'),
    text(', '),
    text('struck', 'strike'),
    text(', '),
    text('marked', 'highlight'),
    text(' and '),
    text('npm install', 'code'),
    text('. A '),
    { type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: '/guides/intro' } }] },
    text('.'),
  ),
  p(text('Line one'), { type: 'hardBreak' }, text('line two')),
  { type: 'heading', attrs: { level: 3 }, content: [text('Lists')] },
  {
    type: 'bulletList',
    content: [
      { type: 'listItem', content: [p(text('One'))] },
      {
        type: 'listItem',
        content: [
          p(text('Two')),
          { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('Nested'))] }] },
        ],
      },
    ],
  },
  {
    type: 'orderedList',
    attrs: { start: 3 },
    content: [
      { type: 'listItem', content: [p(text('Third'))] },
      { type: 'listItem', content: [p(text('Fourth'))] },
    ],
  },
  {
    type: 'taskList',
    content: [
      { type: 'taskItem', attrs: { checked: true }, content: [p(text('Done'))] },
      { type: 'taskItem', attrs: { checked: false }, content: [p(text('To do'))] },
    ],
  },
  { type: 'blockquote', content: [p(text('A quote'))] },
  { type: 'callout', attrs: { kind: 'warning' }, content: [p(text('Careful now'))] },
  {
    type: 'codeBlock',
    attrs: { language: 'bash', filename: 'setup.sh' },
    content: [text('echo "```"\nls -la')],
  },
  { type: 'horizontalRule' },
  {
    type: 'details',
    content: [
      { type: 'detailsSummary', content: [text('Hint <one>')] },
      { type: 'detailsContent', content: [p(text('The flag is here'))] },
    ],
  },
  {
    type: 'image',
    attrs: { src: '/media/0123456789abcdef01234567.png', alt: 'A diagram', caption: 'Figure 1' },
  },
  {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: [
          { type: 'tableHeader', content: [p(text('Name'))] },
          { type: 'tableHeader', content: [p(text('Value'))] },
        ],
      },
      {
        type: 'tableRow',
        content: [
          { type: 'tableCell', content: [p(text('a|b'))] },
          { type: 'tableCell', content: [p(text('x', 'code'))] },
        ],
      },
    ],
  },
);

describe('Markdown export', () => {
  const markdown = toMarkdown(SAMPLE, { title: 'Intro: "quotes"', description: 'Short' });

  it('writes front matter, headings and inline formatting', () => {
    expect(
      markdown.startsWith('---\ntitle: "Intro: \\"quotes\\""\ndescription: "Short"\n---\n\n'),
    ).toBe(true);
    expect(markdown).toContain('## Getting started');
    expect(markdown).toContain(
      'Some **bold**, _italic_, ~~struck~~, ==marked== and `npm install`. A [link](/guides/intro).',
    );
    expect(markdown).toContain('Line one\\\nline two');
  });

  it('writes lists, tasks, quotes, callouts and code', () => {
    expect(markdown).toContain('- One\n- Two\n\n  - Nested');
    expect(markdown).toContain('3. Third\n4. Fourth');
    expect(markdown).toContain('- [x] Done\n- [ ] To do');
    expect(markdown).toContain('> A quote');
    expect(markdown).toContain('> [!WARNING]\n> Careful now');
    // The fence is longer than the backticks inside the code.
    expect(markdown).toContain('````bash title="setup.sh"\necho "```"\nls -la\n````');
  });

  it('writes details, images and tables', () => {
    expect(markdown).toContain(
      '<details>\n<summary>Hint &lt;one&gt;</summary>\n\nThe flag is here\n\n</details>',
    );
    expect(markdown).toContain('![A diagram](/media/0123456789abcdef01234567.png "Figure 1")');
    expect(markdown).toContain('| Name | Value |\n| --- | --- |\n| a\\|b | `x` |');
  });

  it('escapes text that would otherwise turn into Markdown', () => {
    const out = toMarkdown(
      doc(p(text('# not a heading *nor* [a link]')), p(text('1. not a list'))),
    );
    expect(out).toBe('\\# not a heading \\*nor\\* \\[a link\\]\n\n1\\. not a list\n');
  });

  it('drops unsafe links but keeps their text', () => {
    const out = toMarkdown(
      doc(
        p({
          type: 'text',
          text: 'click',
          marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
        }),
      ),
    );
    expect(out).toBe('click\n');
  });

  it('keeps marks open across neighbouring text', () => {
    const out = toMarkdown(
      doc(
        p(
          { type: 'text', text: 'bold ', marks: [{ type: 'bold' }] },
          { type: 'text', text: 'both', marks: [{ type: 'bold' }, { type: 'italic' }] },
        ),
      ),
    );
    expect(out).toBe('**bold _both_**\n');
  });
});

describe('Markdown import', () => {
  it('reads front matter, or a leading # heading, as the title', () => {
    expect(fromMarkdown('---\ntitle: "Hello"\ndescription: Hi there\n---\n\nText').title).toBe(
      'Hello',
    );
    const page = fromMarkdown('# My page\n\nBody text');
    expect(page.title).toBe('My page');
    expect(page.doc.content).toEqual([p(text('Body text'))]);
    expect(fromMarkdown('Just text').title).toBeUndefined();
  });

  it('moves headings down a level when the file uses H1 for sections', () => {
    const page = fromMarkdown('# Title\n\n# Section\n\n## Sub');
    expect(page.doc.content?.map((node) => node.attrs?.level)).toEqual([2, 3]);
  });

  it('reads back everything it exports', () => {
    const page = fromMarkdown(toMarkdown(SAMPLE, { title: 'T', description: 'D' }));
    expect(page.title).toBe('T');
    expect(page.description).toBe('D');
    expect(render(page.doc)).toBe(render(SAMPLE));
  });

  it('turns GitHub alerts into callouts and checkbox lists into task lists', () => {
    const page = fromMarkdown('> [!TIP]\n> Use the shortcut.\n\n- [ ] a\n- [X] b');
    expect(page.doc.content?.[0]).toEqual({
      type: 'callout',
      attrs: { kind: 'tip' },
      content: [p(text('Use the shortcut.'))],
    });
    expect(page.doc.content?.[1]?.type).toBe('taskList');
    expect(page.doc.content?.[1]?.content?.map((item) => item.attrs?.checked)).toEqual([
      false,
      true,
    ]);
  });

  it('shows raw HTML as text and refuses unsafe links and images', () => {
    const page = fromMarkdown(
      '<script>alert(1)</script>\n\n[x](javascript:alert(1)) ![y](data:image/png;base64,AAAA)',
    );
    const html = render(page.doc);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    // markdown-it leaves a javascript: link as plain text; the image keeps only its alt text.
    expect(html).not.toContain('href="javascript');
    expect(html).not.toContain('data:image');
    expect(html).toContain('<p>[x](javascript:alert(1)) y</p>');
  });

  it('gives the editor blocks it can load (list items start with a paragraph)', () => {
    const page = fromMarkdown('- ```\n  code\n  ```\n\n>\n');
    const item = page.doc.content?.[0]?.content?.[0];
    expect(item?.content?.[0]).toEqual({ type: 'paragraph' });
    expect(page.doc.content?.[1]).toEqual({ type: 'blockquote', content: [{ type: 'paragraph' }] });
  });

  it('puts images between paragraphs as their own blocks', () => {
    const page = fromMarkdown('Before ![pic](/media/a.png) after');
    expect(page.doc.content?.map((node) => node.type)).toEqual(['paragraph', 'image', 'paragraph']);
  });
});
