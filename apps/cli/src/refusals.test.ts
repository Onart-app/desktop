import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  gen,
  genShort,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

/** The message of a failed run's one JSON object. */
const messageOf = (json: Record<string, unknown>): string =>
  String((json.error as { message?: unknown }).message);

describe('onart settings set, refused', () => {
  it('names the key and the range of a value outside it, and what the key takes for a value of the wrong kind', async () => {
    const url = await fakeStudio(studioRoutes({}));
    seen.length = 0;

    const depth = await gen(['settings', 'set', 'history.depth', '0'], { ONART_URL: url });
    const port = await gen(['settings', 'set', 'agent.mcp.port', '9225'], { ONART_URL: url });
    const kind = await gen(['settings', 'set', 'history.depth', 'deep'], { ONART_URL: url });

    expect(depth.exitCode).toBe(1);
    expect(messageOf(depth.json)).toMatch(/history\.depth.*>=15/);
    expect(messageOf(port.json)).toMatch(/agent\.mcp\.port.*9223/);
    expect(messageOf(kind.json)).toMatch(/history\.depth takes number/);
    expect(seen).toHaveLength(0);
  });

  it('names the field and never repeats what was typed when the value carries a key', async () => {
    const url = await fakeStudio(studioRoutes({}));
    seen.length = 0;
    const typed = 'sk-typed-in-the-terminal';
    // a value outside its rule, and a value of the wrong kind, for each key that carries a key
    const asked = [
      ['llm.connect', { address: 'not an address', key: typed }],
      ['llm.serverKey', { id: 'first', key: typed }],
      ['cloud.connect', { type: 'nothing', address: 'https://api.example.com', key: typed }],
    ] as const;

    for (const [key, value] of asked) {
      const refused = await gen(['settings', 'set', key, JSON.stringify(value)], {
        ONART_URL: url,
      });
      expect(refused.exitCode, key).toBe(1);
      expect(messageOf(refused.json), key).toContain(key);
      expect(JSON.stringify(refused.json), key).not.toContain(typed);
      expect(refused.stderr, key).not.toContain(typed);
    }
    expect(seen).toHaveLength(0);
  });
});

describe('onart frames list, empty', () => {
  it('keeps the list in the answer when the gallery or the trash holds no frame', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/frames/list': () => ({ items: [], nextCursor: null }) }),
    );
    const gallery = await genShort(['frames', 'list', '--query', 'zzzz'], { ONART_URL: url });
    const trash = await genShort(['frames', 'list', '--trash'], { ONART_URL: url });
    expect(gallery.json).toEqual({ frames: [] });
    expect(trash.json).toEqual({ frames: [] });
  });
});
