/**
 * A crash during the anonymous session leaves nothing readable over a studio on port 0
 * with its own data dir, the stub engine and a fake ComfyUI. The session ran jobs (a remix with a ref among them) and
 * previewed a frame; one more job is stuck `running` in the engine when the studio is stopped without ending the session. At
 * that moment, and after the start-up purge, the engine's `input\` and `output\` folders and `cache\thumbs` hold no file, and no
 * file of the data dir holds the session's prompt or a picture a viewer could open. The kill is the studio's forced stop:
 * the engines wrote nothing to disk, so no moment of a real kill matters.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER, SubmitResultSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { waitFor } from '@onart/contracts/testing';
import { useProjectsWorld } from './testing/projects-world.ts';
import { generateIn, SESSION_MARKER as MARKER } from './testing/session-jobs.ts';
import { engineSetup, onSide } from './testing/studio-world.ts';

const world = useProjectsWorld();

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

/** Every file under `dir` (none when it does not exist), its path and bytes. */
const filesUnder = (dir: string): { path: string; bytes: Buffer }[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .map((path) => ({ path, bytes: readFileSync(path) }))
    : [];

/** The folders a plain copy of a session picture would land in: the engine's, and the preview cache. */
const placesOfPlainCopies = (dataDir: string): string[] =>
  [
    join(dataDir, 'engine', 'input'),
    join(dataDir, 'engine', 'output'),
    join(dataDir, 'cache', 'thumbs'),
  ].flatMap((dir) => filesUnder(dir).map(({ path }) => path));

/** What a viewer or a search could read: a file with the marker or a PNG's signature in it. */
const readable = (dataDir: string): string[] =>
  filesUnder(dataDir)
    .filter(({ bytes }) => bytes.includes(MARKER) || bytes.subarray(0, 4).equals(PNG_SIGNATURE))
    .map(({ path }) => path);

describe('a crash during the anonymous session', () => {
  it('leaves nothing readable in the engine’s folders, the preview cache or the data dir, a stuck job included, and the next start purges the rest', async () => {
    const hold = { on: false };
    const afterStep = (): Promise<void> =>
      hold.on ? new Promise<void>(() => undefined) : Promise.resolve();
    const { studio, client } = await world.start(undefined, {
      engines: engineSetup({ afterStep }),
    });
    const session = await client.anonymous.start();
    const first = await generateIn(client, session, `a coin, ${MARKER}`);
    const frameId = first?.frameId ?? 'frm_0000000000';
    expect(
      (
        await generateIn(client, session, `a coin again, ${MARKER}`, {
          mode: 'remix',
          refs: [frameId],
        })
      )?.state,
    ).toBe('done');
    // the user looks at a frame and its preview: both come from the sealed file, in memory
    for (const path of [`/files/${frameId}`, `/files/${frameId}?w=256`]) {
      const answer = await fetch(`${studio.url}${path}`, { headers: { [CLIENT_HEADER]: 'web' } });
      expect(answer.status).toBe(200);
    }
    // a job whose engine run never ends: a remix, so its ref would have been staged in `input\`
    hold.on = true;
    const thread = await client.threads.ensure({ projectId: session.projectId, slug: 'main' });
    SubmitResultSchema.parse(
      await client.generate.submit({
        projectId: session.projectId,
        threadId: thread.id,
        model: 'stub',
        mode: 'remix',
        prompt: `a stuck coin, ${MARKER}`,
        profile: 'sketch',
        aspect: '1:1',
        seeds: [3],
        refs: [frameId],
      }),
    );
    await waitFor(
      async () => (await onSide(client, 'session').queue.status()).running !== null,
      'the job to stick',
    );

    expect(placesOfPlainCopies(world.dataDir)).toEqual([]);
    expect(readable(world.dataDir)).toEqual([]);
    expect(filesUnder(join(world.dataDir, 'anonymous')).length).toBeGreaterThan(0); // the sealed files are there to be left

    // the kill: the studio stops with the session alive and the job stuck
    await world.stopAll();

    expect(placesOfPlainCopies(world.dataDir)).toEqual([]);
    expect(readable(world.dataDir)).toEqual([]);
    hold.on = false;
    await world.start();
    expect(filesUnder(join(world.dataDir, 'anonymous'))).toEqual([]);
    expect(placesOfPlainCopies(world.dataDir)).toEqual([]);
    expect(readable(world.dataDir)).toEqual([]);
  });
});
