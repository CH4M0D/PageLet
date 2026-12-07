import { describe, expect, it } from 'vitest';
import { renderDocument } from '../../src/content/render.js';
import { MAX_DEPTH, parseDocument } from '../../src/content/schema.js';
import type { DocNode, RenderLabels } from '../../src/content/types.js';
import { safeUrl } from '../../src/content/urls.js';

const labels: RenderLabels = {
  anchor: 'Link to this section',
  callout: { info: 'Info', tip: 'Tip', warning: 'Warning', danger: 'Danger' },
  video: { play: 'Play video', notice: { youtube: 'From YouTube.', vimeo: 'From Vimeo.' } },
};

const text = (value: string, marks?: DocNode['marks']): DocNode =>
  marks ? { type: 'text', text: value, marks } : { type: 'text', text: value };
const p = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });
const html = (...content: DocNode[]): string => renderDocument(doc(...content), { labels }).html;

describe('blocks', () => {
  it('paragraphs, quotes, dividers and line breaks', () => {
    expect(html(p(text('a'), { type: 'hardBreak' }, text('b')))).toBe('<p>a<br>b</p>');
    expect(html({ type: 'blockquote', content: [p(text('q'))] })).toBe(
      '<blockquote><p>q</p></blockquote>',
    );
    expect(html({ type: 'horizontalRule' })).toBe('<hr>');
  });

  it('headings are H2–H4 with a self-link', () => {
    expect(html({ type: 'heading', attrs: { level: 3 }, content: [text('Set up')] })).toBe(
      '<h3 id="set-up">Set up<a class="anchor" href="#set-up" aria-label="Link to this section">#</a></h3>',
    );
    expect(html({ type: 'heading', attrs: { level: 1 }, content: [text('x')] })).toMatch(/^<h2 /);
    expect(html({ type: 'heading', attrs: { level: 6 }, content: [text('x')] })).toMatch(/^<h4 /);
  });

  it('bullet, numbered and task lists', () => {
    const item = (s: string): DocNode => ({ type: 'listItem', content: [p(text(s))] });
    expect(html({ type: 'bulletList', content: [item('a')] })).toBe('<ul><li><p>a</p></li></ul>');
    expect(html({ type: 'orderedList', attrs: { start: 3 }, content: [item('a')] })).toBe(
      '<ol start="3"><li><p>a</p></li></ol>',
    );
    const task = html({
      type: 'taskList',
      content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(text('done'))] }],
    });
    expect(task).toContain('<input type="checkbox" disabled checked>');
    expect(task).toContain('tasks__item--done');
  });

  it('code blocks with language label and file name', () => {
    const out = html({
      type: 'codeBlock',
      attrs: { language: 'bash', filename: 'setup.sh' },
      content: [text('echo "<hi>" && ls')],
    });
    expect(out).toContain('data-language="bash"');
    expect(out).toContain('<span class="code__filename">setup.sh</span>');
    expect(out).toContain('<span class="code__language">Bash</span>');
    expect(out).toContain('echo &quot;&lt;hi&gt;&quot; &amp;&amp; ls');
  });

  it('unknown code languages fall back to plain text', () => {
    const out = html({
      type: 'codeBlock',
      attrs: { language: 'x" onclick="evil' },
      content: [text('a')],
    });
    expect(out).toContain('data-language="plaintext"');
    expect(out).not.toContain('onclick');
  });

  it('uses the highlighter when given, but not for plain text', () => {
    const highlight = (code: string, lang: string) => `<pre class="shiki">${lang}:${code}</pre>`;
    const render = (language: string) =>
      renderDocument(doc({ type: 'codeBlock', attrs: { language }, content: [text('x')] }), {
        labels,
        highlight,
      }).html;
    expect(render('python')).toContain('<pre class="shiki">python:x</pre>');
    expect(render('plaintext')).toContain('<pre class="code__pre">');
  });

  it('callouts of each kind, with unknown kinds shown as info', () => {
    expect(
      html({ type: 'callout', attrs: { kind: 'danger' }, content: [p(text('careful'))] }),
    ).toBe(
      '<aside class="callout callout--danger"><p class="callout__label">Danger</p><div class="callout__body"><p>careful</p></div></aside>',
    );
    expect(html({ type: 'callout', attrs: { kind: 'evil' }, content: [] })).toContain(
      'callout--info',
    );
  });

  it('spoilers are closed <details> elements', () => {
    const out = html({
      type: 'details',
      content: [
        { type: 'detailsSummary', content: [text('Hint')] },
        { type: 'detailsContent', content: [p(text('Try port 8080'))] },
      ],
    });
    expect(out).toBe(
      '<details class="spoiler"><summary>Hint</summary><div class="spoiler__body"><p>Try port 8080</p></div></details>',
    );
    expect(out).not.toContain(' open');
  });

  it('images with alt, caption, width and size', () => {
    const out = html({
      type: 'image',
      attrs: {
        src: '/media/a.webp',
        alt: 'A "cat"',
        caption: 'Caption',
        width: 'wide',
        naturalWidth: 800,
        naturalHeight: 600,
      },
    });
    expect(out).toBe(
      '<figure class="image image--wide"><img src="/media/a.webp" alt="A &quot;cat&quot;" width="800" height="600" loading="lazy" decoding="async"><figcaption>Caption</figcaption></figure>',
    );
  });

  it('tables with header cells and spans', () => {
    const out = html({
      type: 'table',
      content: [
        { type: 'tableRow', content: [{ type: 'tableHeader', content: [p(text('Port'))] }] },
        {
          type: 'tableRow',
          content: [{ type: 'tableCell', attrs: { colspan: 2 }, content: [p(text('22'))] }],
        },
      ],
    });
    expect(out).toBe(
      '<div class="table-wrap"><table><tr><th scope="col"><p>Port</p></th></tr><tr><td colspan="2"><p>22</p></td></tr></table></div>',
    );
  });

  it('marks nest in a stable order and ignore duplicates', () => {
    const marked = text('x', [
      { type: 'italic' },
      { type: 'bold' },
      { type: 'bold' },
      { type: 'code' },
    ]);
    expect(html(p(marked))).toBe('<p><strong><em><code>x</code></em></strong></p>');
    expect(html(p(text('y', [{ type: 'highlight' }, { type: 'strike' }])))).toBe(
      '<p><s><mark>y</mark></s></p>',
    );
  });

  it('links: external ones get rel, internal ones stay plain', () => {
    expect(html(p(text('ext', [{ type: 'link', attrs: { href: 'https://example.com' } }])))).toBe(
      '<p><a href="https://example.com" rel="noopener noreferrer">ext</a></p>',
    );
    expect(html(p(text('int', [{ type: 'link', attrs: { href: '/guides/intro#setup' } }])))).toBe(
      '<p><a href="/guides/intro#setup">int</a></p>',
    );
  });
});

describe('security', () => {
  it('escapes text, so HTML in content is shown, never run', () => {
    const out = html(p(text('<script>alert(1)</script><img src=x onerror=alert(1)>')));
    expect(out).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;</p>',
    );
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//evil.example/x',
    '\\\\evil.example',
    'file:///etc/passwd',
  ])('drops unsafe link %j but keeps the text', (href) => {
    expect(html(p(text('click', [{ type: 'link', attrs: { href } }])))).toBe('<p>click</p>');
  });

  it('drops images with unsafe sources entirely', () => {
    expect(html({ type: 'image', attrs: { src: 'javascript:alert(1)', alt: 'x' } })).toBe('');
    expect(
      html({ type: 'image', attrs: { src: 'data:image/svg+xml,<svg onload=alert(1)>' } }),
    ).toBe('');
    expect(safeUrl('mailto:a@b.c', 'image')).toBeUndefined();
    expect(safeUrl('mailto:a@b.c', 'link')).toBe('mailto:a@b.c');
  });

  it('escapes attribute values that try to break out', () => {
    const out = html({
      type: 'image',
      attrs: { src: '/a.png', alt: '"><script>alert(1)</script>' },
    });
    expect(out).toContain('alt="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"');
    expect(out).not.toContain('<script>');
  });

  it('never outputs raw HTML nodes, even if the JSON contains them', () => {
    const out = html(
      { type: 'html', attrs: { content: '<script>alert(1)</script>' } },
      { type: 'rawHTML', text: '<b>x</b>' },
      p(text('kept')),
    );
    expect(out).toBe('<p>kept</p>');
  });

  it('ignores unknown marks and event-handler attributes', () => {
    const out = html(p(text('x', [{ type: 'onclick', attrs: { onclick: 'alert(1)' } }])));
    expect(out).toBe('<p>x</p>');
    expect(
      html({ type: 'paragraph', attrs: { onclick: 'alert(1)', class: 'x' }, content: [text('y')] }),
    ).toBe('<p>y</p>');
  });
});

describe('robustness', () => {
  it('drops unknown nodes, including their content', () => {
    expect(html({ type: 'mystery', content: [p(text('hidden'))] }, p(text('shown')))).toBe(
      '<p>shown</p>',
    );
  });

  it('accepts JSON text and survives garbage', () => {
    expect(renderDocument(JSON.stringify(doc(p(text('a')))), { labels }).html).toBe('<p>a</p>');
    for (const bad of [null, 42, 'not json', [], { type: 'paragraph' }, { content: 'x' }]) {
      expect(renderDocument(bad, { labels }).html).toBe('');
    }
  });

  it('stops at the depth limit instead of overflowing the stack', () => {
    let node: DocNode = p(text('deep'));
    for (let i = 0; i < MAX_DEPTH + 20; i++) node = { type: 'blockquote', content: [node] };
    expect(() => renderDocument(doc(node), { labels })).not.toThrow();
    expect(JSON.stringify(parseDocument(doc(node)))).not.toContain('deep');
  });
});

describe('table of contents, plain text and reading time', () => {
  const page = doc(
    { type: 'heading', attrs: { level: 2 }, content: [text('Install')] },
    p(text('Run the installer. '.repeat(10))),
    {
      type: 'heading',
      attrs: { level: 3 },
      content: [text('On '), text('Linux', [{ type: 'bold' }])],
    },
    { type: 'heading', attrs: { level: 2 }, content: [text('Install')] },
    { type: 'heading', attrs: { level: 2 }, content: [text('Main')] },
    { type: 'heading', attrs: { level: 2 }, content: [text('日本語')] },
  );
  const result = renderDocument(page, { labels });

  it('lists headings with unique, layout-safe ids', () => {
    expect(result.toc).toEqual([
      { id: 'install', text: 'Install', level: 2 },
      { id: 'on-linux', text: 'On Linux', level: 3 },
      { id: 'install-2', text: 'Install', level: 2 },
      { id: 'main-2', text: 'Main', level: 2 },
      { id: 'section', text: '日本語', level: 2 },
    ]);
  });

  it('extracts readable plain text for search', () => {
    expect(result.plainText.startsWith('Install\nRun the installer.')).toBe(true);
    expect(result.plainText).toContain('On Linux');
    expect(result.plainText).not.toContain('<');
  });

  it('estimates reading time, at least one minute', () => {
    expect(result.readingMinutes).toBe(1);
    const long = doc(p(text('word '.repeat(2200))));
    expect(renderDocument(long, { labels }).readingMinutes).toBe(10);
  });
});
