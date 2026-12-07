import { HUB_README_MAX, DocSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { flattenDoc } from './doc-text.ts';
import { QWEN35_GGUF_README } from './fixtures/qwen35-gguf-readme.ts';
import { htmlDoc, markdownDoc, plainDoc, README_PARSE_MAX, repoDocBase } from './readme.ts';

import type { Doc, DocBlock, DocInline } from '@onart/contracts';

const BASE = repoDocBase('acme/ink', 'a'.repeat(40));

/** The blocks of one kind, at any depth. */
function blocksOf<K extends DocBlock['t']>(
  doc: readonly DocBlock[],
  kind: K,
): Extract<DocBlock, { t: K }>[] {
  return doc.flatMap((block): Extract<DocBlock, { t: K }>[] => {
    const inner =
      block.t === 'list'
        ? blocksOf(block.items.flat(), kind)
        : block.t === 'quote'
          ? blocksOf(block.children, kind)
          : [];
    return block.t === kind ? [block as Extract<DocBlock, { t: K }>, ...inner] : inner;
  });
}

/** The pieces of a line, at any depth. */
const piecesOf = (line: readonly DocInline[]): DocInline[] =>
  line.flatMap((piece) =>
    piece.t === 'strong' || piece.t === 'em' || piece.t === 'link'
      ? [piece, ...piecesOf(piece.children)]
      : [piece],
  );

describe('markdownDoc on a real Hugging Face card', () => {
  const doc = markdownDoc(
    QWEN35_GGUF_README,
    repoDocBase('unsloth/Qwen3.5-4B-GGUF', 'b'.repeat(40)),
  );

  it('holds the benchmark table with its header row and its group rows', () => {
    const [table] = blocksOf(doc, 'table');
    const rows = table?.rows ?? [];
    const textOf = (cell: { children: readonly DocInline[] }): string =>
      flattenDoc([{ t: 'p', children: [...cell.children] }]);

    const header = rows[0] ?? [];
    expect(header.every((cell) => cell.head === true)).toBe(true);
    expect(header.map(textOf)).toContain('GPT-OSS-120B');
    const group = rows[1] ?? [];
    expect(group).toHaveLength(1);
    expect(group[0]).toMatchObject({ span: 7 });
    expect(textOf(group[0] ?? { children: [] })).toBe('Knowledge & STEM');
    expect((rows[2] ?? []).map(textOf).slice(0, 3)).toEqual(['MMLU-Pro', '80.8', '74.8']);
  });

  it('keeps the headings, the nested list, the alert and the code', () => {
    expect(blocksOf(doc, 'heading').map((heading) => heading.level)).toEqual(
      expect.arrayContaining([1, 2, 3]),
    );
    const nested = blocksOf(doc, 'list').filter((list) =>
      list.items.some((item) => item.some((b) => b.t === 'list')),
    );
    expect(nested.length).toBeGreaterThan(0);
    const alert = blocksOf(doc, 'quote')[0];
    expect(alert?.children[0]).toMatchObject({
      t: 'p',
      children: [{ t: 'strong' }, { t: 'text' }],
    });
    expect(blocksOf(doc, 'code')[0]).toMatchObject({ lang: 'shell' });
  });

  it('cuts the front matter and holds nothing the source styled', () => {
    const text = flattenDoc(doc);
    expect(text).not.toContain('library_name');
    expect(JSON.stringify(doc)).not.toMatch(/style|padding|#7c3aed/);
    expect(DocSchema.safeParse(doc).success).toBe(true);
  });

  it('resolves a picture by a relative path against the repo, and flattens to plain text', () => {
    const relative = markdownDoc('![logo](images/logo.png)\n\nSee [the file](docs/USE.md).', BASE);
    expect(blocksOf(relative, 'image')[0]?.src).toBe(
      `https://huggingface.co/acme/ink/resolve/${'a'.repeat(40)}/images/logo.png`,
    );
    const link = piecesOf(blocksOf(relative, 'p')[0]?.children ?? []).find(
      (piece) => piece.t === 'link',
    );
    expect(link).toMatchObject({
      href: `https://huggingface.co/acme/ink/blob/${'a'.repeat(40)}/docs/USE.md`,
    });
    expect(flattenDoc(relative)).toBe('See the file.');
  });
});

describe('markdownDoc', () => {
  it('reads a GitHub table with its header and rows', () => {
    const doc = markdownDoc('| Name | Size |\n| --- | --- |\n| a | 1 GB |\n| b | 2 GB |\n');
    const [table] = blocksOf(doc, 'table');
    expect(table?.rows).toHaveLength(3);
    expect(flattenDoc(doc)).toBe('Name · Size\na · 1 GB\nb · 2 GB');
  });

  it('cuts a card’s metadata pasted under a heading, closed or running to the end', () => {
    const card = 'license: apache-2.0\nbase_model: Qwen&#x2F;Qwen-Image-2.1\ntags:\n- qwen\n- lora';
    expect(flattenDoc(markdownDoc(`# Qwen LoRAs\n\n---\n${card}\n---\n\nUse it well.`))).toBe(
      'Qwen LoRAs\n\nUse it well.',
    );
    expect(flattenDoc(markdownDoc(`Title\n\n---\n${card}`))).toBe('Title');
    expect(blocksOf(markdownDoc('Title\n\n---\n\nA rule, then prose.'), 'p')).toHaveLength(2);
  });

  it('turns lists, code and entities into blocks and text', () => {
    const doc = markdownDoc(
      '1. one\n2. two\n   - deeper\n\n```ts\nconst a = 1 < 2;\n```\n\nQwen&#x2F;Image &amp; `x`',
    );
    const [list] = blocksOf(doc, 'list');
    expect(list).toMatchObject({ ordered: true });
    expect(list?.items).toHaveLength(2);
    expect(blocksOf(doc, 'code')[0]).toMatchObject({ text: 'const a = 1 < 2;', lang: 'ts' });
    expect(flattenDoc(doc)).toContain('Qwen/Image & `x`');
  });

  it('drops scripts, styles, frames, event handlers and unsafe addresses', () => {
    const doc = markdownDoc(
      [
        'Hello <script>alert(1)</script><style>p { color: red }</style> world',
        '',
        '<iframe src="https://evil.example/x"></iframe>',
        '',
        '<img src="x" onerror="alert(1)" alt="broken">',
        '',
        '<a href="javascript:alert(1)" onclick="steal()">js link</a> <a href="data:text/html,hi">data link</a> <a href="http://plain.example">http link</a>',
        '',
        '[md js](javascript:alert(2)) ![pic](data:image/png;base64,AAAA) ![pic2](http://x/y.png)',
        '',
        '<div style="position:fixed" class="x" onmouseover="bad()">boxed</div>',
      ].join('\n'),
      BASE,
    );
    const json = JSON.stringify(doc);
    expect(json).not.toMatch(
      /script|alert|onerror|onclick|javascript|data:|iframe|evil|style|color|fixed|http:/i,
    );
    const text = flattenDoc(doc);
    expect(text).toContain('Hello  world');
    expect(text).toContain('js link');
    expect(text).toContain('boxed');
    expect(
      piecesOf(doc.flatMap((block) => (block.t === 'p' ? block.children : []))).filter(
        (p) => p.t === 'link',
      ),
    ).toHaveLength(0);
  });

  it('survives a page nested far deeper than it reads', () => {
    const doc = markdownDoc(`${'<div><b>'.repeat(20_000)}deep`);
    expect(Array.isArray(doc)).toBe(true);
    expect(markdownDoc('>'.repeat(5_000) + ' quoted').length).toBeLessThan(2);
  });

  it('cuts a long card at the cap, at a block, and keeps the start', () => {
    const paragraphs = Array.from(
      { length: 800 },
      (_, index) => `Paragraph ${String(index)} says something long enough to count.`,
    );
    const doc = markdownDoc(`# Start\n\n${paragraphs.join('\n\n')}`);
    const text = flattenDoc(doc);
    expect(text.length).toBeLessThanOrEqual(HUB_README_MAX);
    expect(text.length).toBeGreaterThan(HUB_README_MAX - 200);
    expect(text.startsWith('Start\n\nParagraph 0')).toBe(true);
  });

  it('reads no more of a source than the cap: a hostile card is cut before it is parsed', () => {
    const padding = (length: number): string => '\n'.repeat(length);
    expect(flattenDoc(markdownDoc(`${padding(README_PARSE_MAX - 4)}tail`))).toBe('tail');
    expect(markdownDoc(`${padding(README_PARSE_MAX)}tail`)).toEqual([]);
    expect(Array.isArray(markdownDoc('[*'.repeat(128 * 1024)))).toBe(true);
  });

  it('cuts one huge table by rows', () => {
    const rows = Array.from(
      { length: 4_000 },
      (_, index) => `<tr><td>row ${String(index)}</td><td>${'x'.repeat(20)}</td></tr>`,
    );
    const doc: Doc = markdownDoc(`<table>${rows.join('')}</table>`);
    expect(flattenDoc(doc).length).toBeLessThanOrEqual(HUB_README_MAX);
    expect(blocksOf(doc, 'table')[0]?.rows.length).toBeGreaterThan(100);
  });

  it('keeps a card cut inside a list item of many lines under the cap', () => {
    const lines = Array.from({ length: 3_000 }, (_, index) => `   - sub ${String(index)} words`);
    const doc = markdownDoc(`1. head\n${lines.join('\n')}\n`);
    const text = flattenDoc(doc);
    expect(text.length).toBeLessThanOrEqual(HUB_README_MAX);
    expect(text.length).toBeGreaterThan(HUB_README_MAX - 2_000);
  });
});

describe('htmlDoc and plainDoc', () => {
  it('reads an HTML description with headings, lists and a link', () => {
    const doc = htmlDoc(
      '<h2>About</h2><p>A <b>strong</b> model.<br>Two lines.</p><ul><li>one</li><li>two<ul><li>deeper</li></ul></li></ul><p><a href="https://example.com/x">site</a></p>',
    );
    expect(doc.map((block) => block.t)).toEqual(['heading', 'p', 'list', 'p']);
    expect(flattenDoc(doc)).toBe(
      'About\n\nA strong model.\nTwo lines.\n\n- one\n- two\n  - deeper\n\nsite',
    );
  });

  it('keeps a template’s plain text as paragraphs with their line breaks', () => {
    const doc = plainDoc('First line\nsecond line\n\nNext paragraph');
    expect(doc).toHaveLength(2);
    expect(flattenDoc(doc)).toBe('First line\nsecond line\n\nNext paragraph');
    expect(plainDoc('   ')).toEqual([]);
  });
});
