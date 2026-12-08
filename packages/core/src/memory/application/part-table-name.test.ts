import { describe, expect, it } from 'vitest';

import { makeMemoryEventBus } from '../../events/testing/index.ts';
import { makeFixedClock } from '../../system/testing/index.ts';
import { makeFakeDemand, makeFakeMemoryConfig } from '../testing/index.ts';
import { makePartTable } from './part-table.ts';

const KEY = 'cutout:aaaaaaaaaaaaaaaa';

/** A table whose names come from `nameOf`. */
const tableNamed = (nameOf: (key: string) => string | undefined) => {
  const clock = makeFixedClock('2026-10-24T10:00:00.000Z');
  return makePartTable(
    {
      clock,
      events: makeMemoryEventBus(clock),
      config: makeFakeMemoryConfig({ toRam: 10, out: 30 }),
      demand: makeFakeDemand(),
      nameOf,
    },
    { laneStatus: () => ({}) as never, armIdle: () => undefined },
  );
};

describe('the name of a part the engine holds that no choice names', () => {
  it('is the name the studio described it by, and the loader’s class only for a part it never described', () => {
    const table = tableNamed((key) => (key === KEY ? 'FeyNobg' : undefined));

    const described = table.upsert({ key: KEY, role: 'cutout', class: 'OnartNobgCutout' });
    const unknown = table.upsert({
      key: 'cutout:bbbbbbbbbbbbbbbb',
      role: 'cutout',
      class: 'OnartCutout',
    });

    expect([described.name, unknown.name]).toEqual(['FeyNobg', 'OnartCutout']);
  });
});
