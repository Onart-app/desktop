import { describe, expect, it } from 'vitest';

import { StoredGenerationRequestSchema } from '@onart/contracts';

import { frameFixture } from '../../testing/fixtures.ts';
import { fakeImported } from '../../testing/fake-gallery.ts';
import { rerunRequestOf, requestSourceFrameOf, requestSourceOf } from './frame-request.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { Frame, FrameId } from '@onart/contracts';

const stored = StoredGenerationRequestSchema.parse({
  projectId: 'prj_0000000001',
  threadId: 'thr_0000000001',
  author: 'agent:fern',
  model: 'qwen-image-2.1',
  mode: 't2i',
  prompt: 'a fox in snow',
  profile: 'standard',
  aspect: '16:9',
  seeds: [7, 8, 9],
  loras: [{ name: 'ink', strength: 0.6 }],
});

describe('rerunRequestOf', () => {
  it('carries the style apart from the prompt', () => {
    const request = rerunRequestOf(
      { projectId: stored.projectId, threadId: stored.threadId },
      { ...stored, style: 'watercolour' },
    );
    expect(request).toMatchObject({ prompt: 'a fox in snow', style: 'watercolour' });
  });

  it('keeps the stored request and asks for one new random seed', () => {
    const request = rerunRequestOf(
      { projectId: stored.projectId, threadId: stored.threadId },
      stored,
    );
    expect(request).toMatchObject({
      model: 'qwen-image-2.1',
      mode: 't2i',
      prompt: 'a fox in snow',
      profile: 'standard',
      aspect: '16:9',
      loras: [{ name: 'ink', strength: 0.6 }],
      seeds: { count: 1 },
    });
  });

  it('keeps the base and the area of an inpainting request', () => {
    const request = rerunRequestOf(
      { projectId: stored.projectId, threadId: stored.threadId },
      { ...stored, init: 'frm_000000000a', mask: 'ast_000000000c' },
    );
    expect(request).toMatchObject({ init: 'frm_000000000a', mask: 'ast_000000000c' });
  });

  it('asks for as many new seeds as it is given', () => {
    const request = rerunRequestOf(
      { projectId: stored.projectId, threadId: stored.threadId },
      stored,
      4,
    );
    expect(request.seeds).toEqual({ count: 4 });
  });

  it('goes to the frame’s own project and thread, as the user’s', () => {
    const request = rerunRequestOf(
      { projectId: 'prj_0000000002', threadId: 'thr_0000000002' },
      stored,
    );
    expect(request).toMatchObject({
      projectId: 'prj_0000000002',
      threadId: 'thr_0000000002',
      author: 'user',
    });
  });
});

describe('requestSourceFrameOf', () => {
  const id = (n: string): FrameId => `frm_000000000${n}` as FrameId;
  const generated = frameFixture(id('a'), { mode: 't2i', parentId: null });
  const cutout = frameFixture(id('b'), { mode: 'cutout', parentId: id('a') });
  const upscaled = frameFixture(id('c'), { mode: 'upscale-2048', parentId: id('b') });
  const orphan = frameFixture(id('d'), { mode: 'cutout', parentId: id('e') });
  const rootless = frameFixture(id('f'), { mode: 'cutout', parentId: null });
  const imported = fakeImported({ id: id('1') });
  const purged = frameFixture(id('g'), { mode: 't2i', status: 'purged' });
  const afterPurge = frameFixture(id('h'), { mode: 'cutout', parentId: id('g') });

  const known = new Map<FrameId, Frame>(
    [generated, cutout, upscaled, orphan, rootless, imported, purged, afterPurge].map((one) => [
      one.id,
      one,
    ]),
  );
  const client = {
    frames: {
      get: ({ id: wanted }: { id: FrameId }) => {
        const frame = known.get(wanted);
        return frame === undefined
          ? Promise.reject(Object.assign(new Error('no frame'), { code: 'NOT_FOUND' }))
          : Promise.resolve(frame);
      },
    },
  } as unknown as StudioClient;

  it('is the frame itself when it was generated without a procedure', async () => {
    expect(await requestSourceFrameOf(client, generated)).toBe(generated);
  });

  it('is the generated frame a cut-out comes from', async () => {
    expect(await requestSourceFrameOf(client, cutout)).toBe(generated);
  });

  it('walks past a cut-out to the generated frame for a 2048 of it', async () => {
    expect(await requestSourceFrameOf(client, upscaled)).toBe(generated);
  });

  it('walks to a purged ancestor: its record and its turn are still there', async () => {
    expect(await requestSourceFrameOf(client, afterPurge)).toBe(purged);
  });

  it('stands on the frame itself when the chain breaks (an ancestor’s record gone, the root)', async () => {
    expect(await requestSourceFrameOf(client, orphan)).toBe(orphan);
    expect(await requestSourceFrameOf(client, rootless)).toBe(rootless);
  });

  it('is none for an imported picture', async () => {
    expect(await requestSourceFrameOf(client, imported)).toBeUndefined();
  });
});

describe('requestSourceOf', () => {
  const origin = frameFixture('frm_0000000001', {
    mode: 't2i',
    parentId: null,
    status: 'purged',
    width: 344,
    height: 192,
    negative: '',
  });
  const cutout = frameFixture('frm_0000000002', { mode: 'cutout', parentId: origin.id });
  const withTurn = (turns: unknown[]): StudioClient =>
    ({
      frames: { get: () => Promise.resolve(origin) },
      threads: { get: () => Promise.resolve({ turns }) },
    }) as unknown as StudioClient;

  it('takes the stored request of a purged original', async () => {
    const turn = { id: origin.turnId, kind: 'generate', request: stored };
    const source = await requestSourceOf(withTurn([turn]), cutout);
    expect(source).toMatchObject({ frame: origin, request: stored, own: false });
  });

  it('builds the request from the frame’s own record when no generation turn is left', async () => {
    const source = await requestSourceOf(withTurn([]), cutout);
    expect(source).toMatchObject({
      own: true,
      frame: origin,
      request: { model: origin.model, prompt: origin.prompt, aspect: '43:24' },
    });
  });

  it('keeps the frame’s style in a request built from its own record', async () => {
    const styled = frameFixture('frm_0000000003', { mode: 't2i', style: 'watercolour' });
    const source = await requestSourceOf(withTurn([]), styled);
    expect(source?.request).toMatchObject({ prompt: styled.prompt, style: 'watercolour' });
  });

  it('has none for an imported picture', async () => {
    expect(await requestSourceOf(withTurn([]), fakeImported({}))).toBeUndefined();
  });
});
