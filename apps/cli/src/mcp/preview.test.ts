import { describe, expect, it } from 'vitest';

import { frameIdsOf, MAX_PREVIEWS, MAX_SHEET_BYTES, withPreviews, withSheet } from './preview.ts';
import { testTool } from './testing/tool-context.ts';

import type { CallToolResult } from '@modelcontextprotocol/server';

const ids = (count: number): string[] =>
  Array.from({ length: count }, (_unused, index) => `frm_000000000${String(index)}`);

const resultOf = (frames: string[]): CallToolResult => ({
  content: [{ type: 'text', text: '{}' }],
  structuredContent: { frames: frames.map((id) => ({ id })) },
});

const WEBP = Buffer.from('RIFFxxxxWEBP');

describe('previews', () => {
  it('adds at most four image blocks from /files/<id>?w=768 and says so for the rest', async () => {
    const asked: string[] = [];
    const fetchImpl = ((url: string) => {
      asked.push(url);
      return Promise.resolve(new Response(WEBP));
    }) as unknown as typeof fetch;
    const { tool } = testTool('http://127.0.0.1:9');
    const result = await withPreviews(resultOf(ids(6)), tool, fetchImpl);
    const images = result.content.filter((block) => block.type === 'image');
    expect(images).toHaveLength(MAX_PREVIEWS);
    expect(images[0]).toMatchObject({ mimeType: 'image/webp', data: WEBP.toString('base64') });
    expect(asked).toEqual(ids(4).map((id) => `http://127.0.0.1:9/files/${id}?w=768`));
    expect(JSON.stringify(result.content)).toContain('first 4 of 6');
    expect(result.content[0]).toEqual({ type: 'text', text: '{}' });
  });

  it('drops an image whose fetch is a 404 and adds a line, keeping the others', async () => {
    const fetchImpl = ((url: string) =>
      Promise.resolve(
        url.includes('0001') ? new Response('no', { status: 404 }) : new Response(WEBP),
      )) as unknown as typeof fetch;
    const result = await withPreviews(
      resultOf(ids(2)),
      testTool('http://127.0.0.1:9').tool,
      fetchImpl,
    );
    expect(result.content.filter((block) => block.type === 'image')).toHaveLength(1);
    expect(JSON.stringify(result.content)).toContain('unavailable (HTTP 404)');
    expect(result.isError).toBeUndefined();
  });

  it('turns a network failure into a line, never a failed tool', async () => {
    const fetchImpl = (() => Promise.reject(new Error('refused'))) as unknown as typeof fetch;
    const result = await withPreviews(
      resultOf(ids(1)),
      testTool('http://127.0.0.1:9').tool,
      fetchImpl,
    );
    expect(JSON.stringify(result.content)).toContain('refused');
  });

  it('leaves an error result and a result without frames alone', async () => {
    const { tool } = testTool('http://127.0.0.1:9');
    const failed: CallToolResult = { ...resultOf(ids(1)), isError: true };
    expect(await withPreviews(failed, tool)).toBe(failed);
    const plain: CallToolResult = { content: [], structuredContent: { jobs: [] } };
    expect(await withPreviews(plain, tool)).toBe(plain);
  });

  it('finds the frame of a frames get result and ignores other ids', () => {
    expect(frameIdsOf({ id: 'frm_0123456789' })).toEqual(['frm_0123456789']);
    expect(frameIdsOf({ id: 'job_0123456789' })).toEqual([]);
    expect(frameIdsOf(undefined)).toEqual([]);
  });
});

describe('withSheet', () => {
  const answer = (structuredContent: object = {}): CallToolResult => ({
    content: [{ type: 'text', text: '{}' }],
    structuredContent,
  });
  const PNG = Buffer.from('PNG-bytes');

  it('adds the PNG the command carried as an image, or a line when it is over the limit', async () => {
    const shown = await withSheet(answer(), new Uint8Array(PNG));
    expect(shown.content).toEqual([
      { type: 'text', text: '{}' },
      { type: 'image', mimeType: 'image/png', data: PNG.toString('base64') },
    ]);

    const huge = await withSheet(answer(), new Uint8Array(MAX_SHEET_BYTES + 1));
    expect(huge.content).toHaveLength(2);
    expect(huge.content[1]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('too large') as unknown,
    });
    const failed: CallToolResult = { ...answer(), isError: true };
    expect(await withSheet(failed, new Uint8Array(PNG))).toBe(failed);
  });

  it('reads the agent’s own file when only the text answer of `onart sheet` names one', async () => {
    const asked: string[] = [];
    const read = (path: string): Promise<Buffer> => {
      asked.push(path);
      return Promise.resolve(PNG);
    };
    const shown = await withSheet(answer({ file: '/mnt/e/mine/a.png' }), undefined, read);
    expect(asked).toEqual(['/mnt/e/mine/a.png']);
    expect(shown.content[1]).toMatchObject({ type: 'image' });

    const lost = await withSheet(answer({ file: '/mnt/e/gone.png' }), undefined, () =>
      Promise.reject(new Error('ENOENT')),
    );
    expect(lost.content[1]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('ENOENT') as unknown,
    });
    const plain = answer({ jobs: [] });
    expect(await withSheet(plain, undefined, read)).toBe(plain);
  });
});
