import { FOLDER_REWEIGH_MS } from '@onart/core';
import { makeFakeFolderMeter, makeFixedClock, makeMemoryEventBus } from '@onart/core/testing';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';

import { buildFolderFacts } from './folder-facts.ts';

import type { EventType } from '@onart/contracts';
import type { FolderKey } from '@onart/core';
import type { StudioConfig } from './config.ts';

const FOLDERS = { gallery: 'E:\\Gallery', models: 'E:\\Models', engine: 'E:\\Engine' };
const DATA_DIR = 'E:\\Root\\data';
const START = '2026-11-06T10:00:00.000Z';

/** Lets the weighing the facts queued finish. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) {
    await Promise.resolve();
  }
};

/** Facts over a meter that knows three folders, a clock and a bus the test moves by hand. */
const rig = async () => {
  const meter = makeFakeFolderMeter({
    [FOLDERS.gallery]: 1,
    [FOLDERS.models]: 1,
    [FOLDERS.engine]: 1,
  });
  const clock = makeFixedClock(START);
  const bus = makeMemoryEventBus(clock);
  const facts = buildFolderFacts(
    {
      settings: {
        pathsInForce: () => FOLDERS,
        announce: () => undefined,
        config: () => ({ dataDir: DATA_DIR }) as StudioConfig,
      },
      bus,
      log: pino({ level: 'silent' }),
      clock,
    },
    meter,
  );
  await facts.read();
  await settle();
  return {
    meter,
    facts,
    /** Publishes an event of `type`; its payload is of no matter to the map. */
    emit: (type: EventType): void => {
      bus.publish({ type, data: {} } as never);
    },
    /** Moves the clock `ms` past the first weighing. */
    after: (ms: number): void => {
      clock.set(new Date(Date.parse(START) + ms).toISOString());
    },
  };
};

/** The folder each event that says files changed marks. */
const MARKS: readonly (readonly [EventType, FolderKey])[] = [
  ['frame.created', 'gallery'],
  ['gallery.move', 'gallery'],
  ['models.download', 'models'],
  ['models.files', 'models'],
  ['loras.download', 'models'],
  ['llm.download', 'models'],
  ['environment.status', 'engine'],
];

describe('the folders marked changed by the studio’s events', () => {
  it.each(MARKS)(
    '%s marks the %s folder, which is weighed again once the pause since its last weighing is over',
    async (type, key) => {
      const w = await rig();
      const marked = FOLDERS[key];
      const others = Object.values(FOLDERS).filter((folder) => folder !== marked);

      w.emit(type);
      await w.facts.read();
      await settle();
      expect(w.meter.weighed(marked)).toBe(1); // too soon after the last weighing

      w.after(FOLDER_REWEIGH_MS);
      await w.facts.read();
      await settle();
      expect(w.meter.weighed(marked)).toBe(2);
      expect(others.map((folder) => w.meter.weighed(folder))).toEqual([1, 1]);
      await w.facts.stop();
    },
  );

  it('leaves the figures alone for an event that does not say files changed', async () => {
    const w = await rig();

    w.emit('settings.changed');
    w.after(FOLDER_REWEIGH_MS);
    await w.facts.read();
    await settle();

    expect(Object.values(FOLDERS).map((folder) => w.meter.weighed(folder))).toEqual([1, 1, 1]);
    await w.facts.stop();
  });
});
