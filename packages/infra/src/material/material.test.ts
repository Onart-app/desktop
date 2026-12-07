import { mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeMaterialFiles } from './material-store.ts';
import { MATERIAL_LIST_URL, makeMaterialSource } from './material-source.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-material-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const svg = (d: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960"><path d="${d}"/></svg>`;

/** A Google that answers the list and the glyphs of `flight` only, and records every URL asked. */
function fakeGoogle(): { fetch: typeof fetch; asked: string[] } {
  const asked: string[] = [];
  const answer = (url: string): Response => {
    if (url === MATERIAL_LIST_URL) {
      const icons = [
        { name: 'flight', popularity: 5, tags: ['plane', 'plane'], categories: ['Transit'] },
        { name: 'legacy', popularity: 9, unsupported_families: ['Material Symbols Rounded'] },
        { name: 'Bad Name', popularity: 1 },
      ];
      return new Response(`)]}'\n${JSON.stringify({ icons })}`);
    }
    if (url.endsWith('/flight/wght500/20px.svg')) return new Response(svg('M480-480L960-480'));
    if (url.endsWith('/flight/wght500fill1/20px.svg')) return new Response(svg('M0-960L480-480'));
    return new Response('', { status: 404 });
  };
  return {
    fetch: ((input: string) => {
      asked.push(input);
      return Promise.resolve(answer(input));
    }) as unknown as typeof fetch,
    asked,
  };
}

describe('material source', () => {
  it('reads the Rounded icons by name and tag, and draws a glyph on the 20-unit grid from the fixed static host only', async () => {
    const google = fakeGoogle();
    const source = makeMaterialSource({ fetch: google.fetch });
    expect(await source.list()).toEqual([
      { name: 'flight', tags: ['plane'], categories: ['Transit'] },
    ]);
    expect(await source.glyph('flight')).toEqual({
      outline: 'M10 10L20 10',
      fill: 'M0 0L10 10',
    });
    expect(await source.glyph('nothing_here')).toBeUndefined();
    await expect(source.glyph('../flight')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(google.asked.every((url) => /^https:\/\/fonts\.g(oogle|static)\.com\//.test(url))).toBe(
      true,
    );
  });

  it('says offline when Google cannot be reached', async () => {
    const source = makeMaterialSource({
      fetch: (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch,
    });
    await expect(source.list()).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'offline' },
    });
  });

  it('refuses a glyph answer longer than a glyph can be, reading no further', async () => {
    const source = makeMaterialSource({
      fetch: (() =>
        Promise.resolve(
          new Response(svg('M0-960'.padEnd(1024 * 1024, ' ')), { status: 200 }),
        )) as unknown as typeof fetch,
    });
    await expect(source.glyph('flight')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'offline' },
    });
  });
});

describe('material files', () => {
  it('keeps the list and the glyphs, and trims the glyphs no workspace wears to the newest few', async () => {
    // a small room: every write trims by reading the whole folder, so the product's room would make the file operations grow with its square
    const room = 4;
    const files = makeMaterialFiles(dir, room);
    expect(await files.readList()).toBeUndefined();
    await files.writeList({ at: 7, icons: [{ name: 'flight', tags: [], categories: [] }] });
    expect((await files.readList())?.at).toBe(7);

    const worn = new Set(['g0']);
    // each glyph its own use time, one second after the one before (and all before the next write's own «now»): writes that land
    // in the same millisecond under load would otherwise tie, and the trim's «newest» would be the directory's order
    const past = Date.now() - (room + 10) * 1000;
    for (let i = 0; i < room + 3; i += 1) {
      await files.writeGlyph(`g${String(i)}`, `<svg>${String(i)}</svg>`, worn);
      const at = new Date(past + i * 1000);
      utimesSync(join(dir, 'glyphs', `g${String(i)}.svg`), at, at);
    }
    const kept = readdirSync(join(dir, 'glyphs')).filter((file) => file.endsWith('.svg'));
    expect(kept).toHaveLength(room + 1);
    expect(await files.readGlyph('g0')).toBe('<svg>0</svg>');
    expect(await files.readGlyph('g1')).toBeUndefined();
    expect(await files.readGlyph('../list')).toBeUndefined();
  });
});
