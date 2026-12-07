/**
 * `system.switchDataFolder` through a real studio on port 0 with scratch data folders: the same process serves one folder
 * after the other, each keeps its own frames, the folder it leaves is closed whole, a studio at work is not cut, a folder that
 * does not open leaves the old one in force, and only the shell's window may ask.
 */
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER, SHELL_CLIENT_NAME, SubmitResultSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { systemTimers } from '@onart/infra';
import { describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { SWITCH_DRAIN_MS } from './folder-unit.ts';
import { noGpu } from './testing/no-gpu.ts';
import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor, engineSetup } from './testing/studio-world.ts';

import type { Clock, Timers } from '@onart/core';
import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';

const world = useProjectsWorld();

/** The folder the studio is switched to: a sibling of the world's data folder. */
const otherFolder = (): string => join(world.base, 'other');

/** The shell's window: the one caller the switch answers to. */
const shellOf = (url: string) => clientFor(url, { [CLIENT_HEADER]: SHELL_CLIENT_NAME });

/** The size of a folder's write-ahead log; 0 when the file is gone. */
const logSize = (folder: string): number => {
  const file = join(folder, 'studio.db-wal');
  return existsSync(file) ? statSync(file).size : 0;
};

describe('system.switchDataFolder', () => {
  it('serves the other folder in the same process and each folder comes back whole, with nothing of the old one held open', async () => {
    const { studio, client } = await world.start();
    const shell = shellOf(studio.url);
    const alpha = await client.projects.add({
      slug: 'alpha',
      outputRoot: join(world.dataDir, 'projects', 'alpha'),
    });
    const [framed] = await generate(client, alpha, [1]);
    const pid = (await client.system.health()).pid;

    expect(await shell.system.switchDataFolder({ dataDir: otherFolder() })).toEqual({
      switched: true,
      dataDir: otherFolder(),
    });
    // the same process answers at the same address, with the other folder's studio
    expect((await client.system.health()).pid).toBe(pid);
    expect((await client.projects.list()).map((one) => one.slug)).not.toContain('alpha');
    const beta = await client.projects.add({
      slug: 'beta',
      outputRoot: join(otherFolder(), 'projects', 'beta'),
    });
    await generate(client, beta, [2]);

    // the folder left is closed: its log is empty and its files can be renamed (no handle holds them)
    expect(logSize(world.dataDir)).toBe(0);
    for (const name of ['studio.db', 'logs']) {
      renameSync(join(world.dataDir, name), join(world.dataDir, `${name}.moved`));
      renameSync(join(world.dataDir, `${name}.moved`), join(world.dataDir, name));
    }

    await shell.system.switchDataFolder({ dataDir: world.dataDir });
    expect(logSize(otherFolder())).toBe(0);
    const slugs = (await client.projects.list()).map((one) => one.slug);
    expect(slugs).toContain('alpha');
    expect(slugs).not.toContain('beta');
    const kept = await client.frames.list({ turnId: framed?.turnId ?? 'trn_0000000000' });
    expect(kept.items.map((frame) => frame.id)).toEqual([framed?.id]);
  });

  it('is refused to every client but the shell’s window, and changes nothing', async () => {
    const { studio, client } = await world.start();
    for (const headers of [{}, { [CLIENT_HEADER]: 'cli' }]) {
      const refused = await refusalOf(
        clientFor(studio.url, headers).system.switchDataFolder({ dataDir: otherFolder() }),
      );
      expect(refused.code).toBe('FORBIDDEN');
    }
    expect(existsSync(otherFolder())).toBe(false);
    expect((await client.system.health()).ok).toBe(true);
  });

  it('is refused while a job runs, and the studio goes on in its folder', async () => {
    const hold = { on: true, release: undefined as (() => void) | undefined };
    const afterStep = (): Promise<void> =>
      hold.on
        ? new Promise<void>((resolve) => {
            hold.release = resolve;
          })
        : Promise.resolve();
    const { studio, client } = await world.start(undefined, {
      engines: engineSetup({ afterStep }),
    });
    const alpha = await client.projects.add({
      slug: 'alpha',
      outputRoot: join(world.dataDir, 'projects', 'alpha'),
    });
    const thread = await client.threads.ensure({ projectId: alpha.id, slug: 'main' });
    SubmitResultSchema.parse(
      await client.generate.submit({
        projectId: alpha.id,
        threadId: thread.id,
        model: 'stub',
        mode: 'pattern',
        prompt: 'a coin',
        profile: 'sketch',
        aspect: '4:5',
        seeds: [1],
      }),
    );
    await waitFor(async () => (await client.queue.status()).running !== null, 'the job to run');

    const refused = await refusalOf(
      shellOf(studio.url).system.switchDataFolder({ dataDir: otherFolder() }),
    );
    expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'busy' } });
    expect(existsSync(otherFolder())).toBe(false);
    expect((await client.projects.list()).map((one) => one.slug)).toContain('alpha');

    hold.on = false;
    hold.release?.();
  });

  it('puts the old folder back when the new one does not open, and answers failed', async () => {
    const { studio, client } = await world.start();
    const alpha = await client.projects.add({
      slug: 'alpha',
      outputRoot: join(world.dataDir, 'projects', 'alpha'),
    });
    // a studio that was used (it has its database) whose settings file is broken
    const broken = otherFolder();
    mkdirSync(broken, { recursive: true });
    const used = createApp(await loadConfig({ dataDir: broken, port: 0 }), { gpu: noGpu });
    await used.start();
    await used.stop();
    writeFileSync(join(broken, 'config.json'), '{ not json');

    const refused = await refusalOf(
      shellOf(studio.url).system.switchDataFolder({ dataDir: broken }),
    );
    expect(refused).toMatchObject({ code: 'INTERNAL', data: { reason: 'failed' } });
    // the studio answers on the folder it had, with its data
    expect((await client.projects.list()).map((one) => one.id)).toContain(alpha.id);
    expect((await client.system.health()).ok).toBe(true);
  });

  it('stops what a failed open of the new folder had started, so the way back opens the old folder clean', async () => {
    const fakes: FakeComfyEngine[] = [];
    let armed = false;
    // the device sessions read the clock as the new folder's handler is built, after its wire has started its work
    const accessClock: Clock = {
      now: () => {
        if (armed) {
          armed = false;
          throw new Error('the clock broke');
        }
        return new Date();
      },
    };
    const { studio, client } = await world.start(undefined, {
      engines: engineSetup({ onFake: (fake) => fakes.push(fake) }),
      accessClock,
      bound: (folder) => {
        armed = folder.dataDir !== world.dataDir;
        return {};
      },
    });

    const refused = await refusalOf(
      shellOf(studio.url).system.switchDataFolder({ dataDir: otherFolder() }),
    );

    expect(refused).toMatchObject({ code: 'INTERNAL', data: { reason: 'failed' } });
    // three units were built (the start, the failed open, the way back): only the one in force runs
    expect(fakes.map((fake) => fake.calls.stopped > 0)).toEqual([true, true, false]);
    expect((await client.system.health()).ok).toBe(true);
  });
});

/** A signal a test lets go: `entered` says a request reached its hold, `release` lets it on. */
const hold = () => {
  let release = (): void => undefined;
  let reached = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    reached = resolve;
  });
  return { gate, entered, release, reached };
};

/** The switch's wait for the running requests, seen from outside: `waiting` says it started, `expire` is its bound passing. */
const drainWatch = () => {
  let expire = (): void => undefined;
  let begun = (): void => undefined;
  const waiting = new Promise<void>((resolve) => {
    begun = resolve;
  });
  const timers: Timers = {
    after: (ms, run) => {
      if (ms !== SWITCH_DRAIN_MS) {
        return systemTimers.after(ms, run);
      }
      expire = run;
      begun();
      return () => {
        expire = (): void => undefined;
      };
    },
  };
  return {
    timers,
    waiting,
    expire: () => {
      expire();
    },
  };
};

describe('system.switchDataFolder and the requests running in the folder it leaves', () => {
  /** A studio whose `frames.reveal` is held by a fake, with a frame to reveal and the record of what happened in what order. */
  const studioWithHeldRequest = async () => {
    const held = hold();
    const drain = drainWatch();
    const events: string[] = [];
    const { studio, client } = await world.start(undefined, {
      revealer: {
        reveal: async () => {
          held.reached();
          await held.gate;
          events.push('request ended');
        },
      },
      timers: drain.timers,
      bound: (folder) => {
        if (folder.dataDir !== world.dataDir) {
          events.push('other folder opening');
        }
        return {};
      },
    });
    const alpha = await client.projects.add({
      slug: 'alpha',
      outputRoot: join(world.dataDir, 'projects', 'alpha'),
    });
    const [frame] = await generate(client, alpha, [1]);
    const reveal = client.frames.reveal({ id: frame?.id ?? 'frm_0000000000' });
    await held.entered;
    return { studio, client, held, drain, events, reveal };
  };

  it('waits for them to end before the old folder closes, then switches', async () => {
    const { studio, held, drain, events, reveal } = await studioWithHeldRequest();

    const switched = shellOf(studio.url).system.switchDataFolder({ dataDir: otherFolder() });
    await drain.waiting;
    expect(events).toEqual([]);
    held.release();

    expect(await switched).toEqual({ switched: true, dataDir: otherFolder() });
    expect((await reveal).path.win).toContain('alpha');
    expect(events).toEqual(['request ended', 'other folder opening']);
  });

  it('answers busy when one is still running at the bound, and the old folder stays served', async () => {
    const { studio, client, held, drain, events, reveal } = await studioWithHeldRequest();

    const switched = refusalOf(
      shellOf(studio.url).system.switchDataFolder({ dataDir: otherFolder() }),
    );
    await drain.waiting;
    drain.expire();

    expect(await switched).toMatchObject({ code: 'CONFLICT', data: { reason: 'busy' } });
    expect(events).toEqual([]);
    expect(existsSync(otherFolder())).toBe(false);
    expect((await client.projects.list()).map((one) => one.slug)).toContain('alpha');
    held.release();
    await reveal;
  });
});
