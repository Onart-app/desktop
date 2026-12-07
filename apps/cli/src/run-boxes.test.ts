import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const BOX = { x: 0.1, y: 0.2, w: 0.5, h: 0.25, kind: 'text', words: 'SALE', colour: '#aabbcc' };

describe('onart run --boxes', () => {
  it('carries the layout boxes of the file into the request, and refuses a file that holds none before it calls the studio', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cli-boxes-'));
    try {
      writeFileSync(join(dir, 'boxes.json'), JSON.stringify([BOX]), 'utf8');
      writeFileSync(join(dir, 'bad.json'), '[{"x": 0}]', 'utf8');
      const url = await fakeStudio(
        studioRoutes({
          '/rpc/projects/list': () => [PROJECT],
          '/rpc/threads/ensure': () => THREAD,
          '/rpc/generate/submit': () => SUBMITTED,
        }),
      );
      const run = ['run', '--project', 'demo', '--prompt', 'a poster'];

      const sent = await gen([...run, '--boxes', join(dir, 'boxes.json')], { ONART_URL: url });
      const bad = await gen([...run, '--boxes', join(dir, 'bad.json')], { ONART_URL: url });

      expect(sent.exitCode).toBe(0);
      expect(inputsOf('/rpc/generate/submit')).toEqual([
        expect.objectContaining({ boxes: [BOX] }) as unknown,
      ]);
      expect(bad.exitCode).toBe(1);
      expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});
