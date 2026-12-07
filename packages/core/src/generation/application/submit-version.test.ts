import { describe, expect, it } from 'vitest';

import { REQUEST, setupGeneration as setup } from '../../testing/generation-world.ts';

import type { Author, Frame, FrameId, GenerationRequest } from '@onart/contracts';

// generate.submit with asVersion: the edit joins its base's card, and who takes the main follows the author.

const BASE = { ...REQUEST, seeds: [5] };

/** A frame to edit: made by `author` through a real run, with the user's marks on it. */
const withBase = async (author: Author = 'user') => {
  const world = setup();
  await world.submit({ ...BASE, author });
  await world.settle();
  const base = world.frames.rows[0];
  if (base === undefined) {
    throw new Error('no base frame');
  }
  world.frames.update({ ...base, vote: 'like', comment: 'keep' });
  /** An edit of the base, a version of its card when `asVersion`. */
  const edit = async (over: Partial<GenerationRequest> = {}) => {
    const result = await world.submit({
      ...REQUEST,
      mode: 'edit',
      refs: [base.id],
      seeds: [7],
      asVersion: true,
      ...over,
    });
    await world.settle();
    return result;
  };
  const frameOf = (id: FrameId) => world.frames.findById(id);
  /** The newest frame as a read gives it (with its card's marks and count). */
  const newest = () => frameOf(world.frames.rows.at(-1)?.id ?? base.id);
  return { ...world, base, edit, frameOf, newest };
};

describe('generate.submit asVersion', () => {
  it('files the frame in its base’s card as the main, with the marks it took, and never stores the flag', async () => {
    const { edit, base, jobs, turns, bus, frameOf, newest } = await withBase();

    const result = await edit();

    const version = newest();
    expect(version).toMatchObject({ parentId: base.id, cardId: base.id, versionCount: 2 });
    expect(version).not.toHaveProperty('main');
    expect(version).toMatchObject({ vote: 'like', comment: 'keep' });
    expect(frameOf(base.id)).toMatchObject({ main: false, comment: null });
    const record = jobs.findRecord(result.jobIds[0] ?? 'job_0000000000');
    expect(record?.resolved.cardId).toBe(base.id);
    expect(record?.job.cardId).toBe(base.id);
    expect(turns.rows.at(-1)).toMatchObject({ kind: 'generate' });
    expect(turns.rows.at(-1)).not.toHaveProperty('request.asVersion');
    const created = bus.events.filter((event) => event.type === 'frame.created').at(-1);
    expect(created?.data).toMatchObject({ id: version?.id, cardId: base.id, vote: 'like' });
  });

  it('leaves an agent’s edit of the user’s frame in the history, and takes the main on its own card', async () => {
    const lead = await withBase('user');
    await lead.edit({ author: 'agent:fern' });
    expect(lead.newest()).toMatchObject({ cardId: lead.base.id, main: false });
    expect(lead.frameOf(lead.base.id)).toMatchObject({ vote: 'like' });
    expect(lead.frameOf(lead.base.id)).not.toHaveProperty('main');

    const agent = await withBase('agent:fern');
    await agent.edit({ author: 'agent:other' });
    expect(agent.newest()).not.toHaveProperty('main');
    expect(agent.frameOf(agent.base.id)).toMatchObject({ main: false });
  });

  it('takes a picture from outside as the init image and files the result in its card (3.144, «Деталізувати» of an own image)', async () => {
    const { frames, submit, settle } = setup();
    const own = 'frm_00000000ff' as FrameId;
    frames.insert({
      origin: 'imported',
      id: own,
      key: 'k'.repeat(64),
      imageSha256: 'd'.repeat(64),
      projectId: REQUEST.projectId,
      threadId: REQUEST.threadId,
      width: 512,
      height: 640,
      files: {
        image: { win: 'E:/out/own.png', wsl: '/mnt/e/out/own.png' },
        sidecar: { win: 'E:/out/own.json', wsl: '/mnt/e/out/own.json' },
      },
      status: 'active',
    } as unknown as Frame);

    const result = await submit({
      ...REQUEST,
      mode: 'img2img',
      profile: 'detail',
      init: own,
      seeds: [7],
      asVersion: true,
    });
    await settle();

    expect(result.warnings).toEqual([]);
    const version = frames.findById(frames.rows.at(-1)?.id ?? own);
    expect(version).toMatchObject({ parentId: own, cardId: own, versionCount: 2 });
    expect(frames.findById(own)).toMatchObject({ main: false });
  });

  it('makes a card of its own without the flag: the base keeps its place', async () => {
    const { edit, newest, base, frameOf } = await withBase();

    await edit({ asVersion: undefined });

    expect(newest()).toMatchObject({ parentId: base.id });
    expect(newest()).not.toHaveProperty('cardId');
    expect(frameOf(base.id)).not.toHaveProperty('main');
  });

  it('refuses a request with no frame to be a version of, before anything is stored', async () => {
    const { submit, turns, jobs } = await withBase();
    const before = { turns: turns.rows.length, jobs: jobs.records.length };

    await expect(submit({ ...REQUEST, asVersion: true })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'no-base' },
    });

    expect({ turns: turns.rows.length, jobs: jobs.records.length }).toEqual(before);
  });

  it('answers the same edit from the cache and shows the cached version again when the user asks', async () => {
    const { edit, base, frames, frameOf, bus, jobs, newest } = await withBase();
    const first = await edit();
    const version = newest();
    if (version === undefined) {
      throw new Error('no version');
    }
    // the user goes back to the base; the same edit asked again is the version he already has
    frames.setMain(base.id);

    const again = await edit();

    expect(again.cached).toEqual([{ jobId: again.jobIds[0], frameId: version.id }]);
    expect(jobs.findById(again.jobIds[0] ?? 'job_0000000000')?.state).toBe('cached');
    expect(frames.rows).toHaveLength(2);
    expect(frameOf(version.id)?.main).toBeUndefined();
    expect(frameOf(base.id)?.main).toBe(false);
    const changed = bus.events.filter((event) => event.type === 'frame.mainChanged');
    expect(changed.at(-1)?.data).toMatchObject({ cardId: base.id, previousId: base.id });
    expect(first.cached).toEqual([]);
  });

  it('leaves the main alone when an agent hits the cache', async () => {
    const { edit, base, frames, frameOf } = await withBase();
    await edit();
    frames.setMain(base.id);

    await edit({ author: 'agent:fern' });

    expect(frameOf(base.id)).not.toHaveProperty('main');
  });
});
