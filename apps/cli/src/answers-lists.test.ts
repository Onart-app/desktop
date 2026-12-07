import { afterEach, describe, expect, it } from 'vitest';

import { shapeAnswer } from './answers.ts';
import { fakeStudio, genShort, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

/** Every command whose answer carries a list: its path, the studio's empty result for it, and the key an agent reads. */
const LISTS: readonly (readonly [string, object, string])[] = [
  ['memory', { parts: [] }, 'parts'],
  ['hardware', { tier: 'mid', models: [] }, 'models'],
  ['models', { models: [] }, 'models'],
  ['models', { items: [], total: 0 }, 'models'],
  ['project.list', { projects: [] }, 'projects'],
  ['run', { turnId: 'trn_1', frames: [] }, 'frames'],
  ['wait', { turnId: 'trn_1', frames: [] }, 'frames'],
  ['jobs', { jobs: [] }, 'jobs'],
  ['frames.list', { items: [] }, 'frames'],
  ['llm.hub', { items: [], total: 0 }, 'repos'],
  ['helpers', { items: [], total: 0 }, 'helpers'],
  ['preset.list', { presets: [] }, 'presets'],
  ['loras', { loras: [] }, 'loras'],
];

describe('the list answers', () => {
  it('keep an empty list as [] and leave the fields that are absent by meaning out', async () => {
    for (const [path, result, key] of LISTS) {
      const answer = shapeAnswer(
        { exitCode: 0, result, note: '' },
        { path, args: [], opts: {}, wsl: false },
      );
      expect(answer, path).toMatchObject({ result: { [key]: [] } });
      expect(JSON.stringify(answer), path).not.toMatch(/"(?:next|warnings)"/);
    }

    // the same through the CLI: an agent that reads `.models` or `.frames` never meets undefined
    const url = await fakeStudio(
      studioRoutes({ '/rpc/frames/list': () => ({ items: [], nextCursor: null }) }),
    );
    const models = await genShort(['models'], { ONART_URL: url });
    const frames = await genShort(['frames', 'list', '--query', 'zzzz'], { ONART_URL: url });
    expect(models.json).toEqual({ models: [] });
    expect(frames.json).toEqual({ frames: [] });
  });
});
