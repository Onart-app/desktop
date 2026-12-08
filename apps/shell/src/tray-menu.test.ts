import { uk } from '@onart/i18n';
import { describe, expect, it } from 'vitest';

import { setShellLanguage, words } from './speech.ts';
import { memoryOf, partOf } from './testing/fakes-tray.ts';
import { buildTrayMenu } from './tray-menu.ts';

import type { TrayMenuInput } from './tray-menu.ts';

/** The ids of the rows, with `-` for a separator. */
const shape = (input: TrayMenuInput): string[] =>
  buildTrayMenu(input).map((item) => (item.kind === 'separator' ? '-' : item.id));

const IDLE: TrayMenuInput = { memory: memoryOf(), autostart: false, working: false };

/** The memory rows of a menu: id, label and whether the row is live. */
const memoryRows = (input: TrayMenuInput) =>
  buildTrayMenu(input).flatMap((item) =>
    item.kind === 'item' && ['memory-info', 'load-all', 'unload-all'].includes(item.id)
      ? [[item.id, item.label, item.enabled]]
      : [],
  );

describe('buildTrayMenu', () => {
  it('lists every row of an idle studio, in groups', () => {
    expect(shape(IDLE)).toEqual([
      'open-studio',
      'open-browser',
      '-',
      'memory-info',
      'open-memory',
      '-',
      'restart-backend',
      'stop-backend',
      'support-report',
      '-',
      'toggle-autostart',
      '-',
      'quit',
    ]);
  });

  it.each([
    [
      'nothing in memory yet: the chosen set can be loaded',
      [partOf({ name: 'Qwen-Image 2.1' })],
      [
        ['memory-info', 'Памʼять: не завантажено', false],
        ['load-all', 'Усе в памʼять', true],
      ],
    ],
    [
      'a part in VRAM: unload is live, load is gone',
      [partOf({ name: 'Qwen-Image 2.1', state: 'loaded', place: 'vram', vramMb: 4000 })],
      [
        ['memory-info', 'Памʼять: Qwen-Image 2.1 у VRAM', false],
        ['unload-all', 'Усе з памʼяті', true],
      ],
    ],
    [
      'a held chosen part, a held one that is not chosen and a load in progress: each is named with its place',
      [
        partOf({ name: 'Qwen-Image 2.1', state: 'loaded', place: 'vram', vramMb: 4000 }),
        partOf({
          name: 'gemma-4-12b',
          role: 'llm',
          chosen: false,
          state: 'loaded',
          place: 'ram',
          ramMb: 9000,
        }),
        partOf({ name: 'Flux 2', state: 'loading' }),
      ],
      [
        [
          'memory-info',
          'Памʼять: Qwen-Image 2.1 у VRAM, gemma-4-12b у RAM, Flux 2 завантажується',
          false,
        ],
        ['unload-all', 'Усе з памʼяті', true],
      ],
    ],
    [
      'a load in progress says so in the info row',
      [partOf({ name: 'Qwen-Image 2.1', state: 'loading' })],
      [['memory-info', 'Памʼять: завантажується', false]],
    ],
    [
      'a refused load greys «Усе в памʼять» with «немає місця»',
      [
        partOf({
          name: 'Qwen-Image 2.1',
          room: { needMb: 19_000, freeMb: 2000, holders: [], canOffload: false },
        }),
      ],
      [
        ['memory-info', 'Памʼять: не завантажено', false],
        ['load-all', 'Усе в памʼять | немає місця', false],
      ],
    ],
    [
      'a part a job uses greys «Усе з памʼяті» with «іде генерація»',
      [
        partOf({
          name: 'Qwen-Image 2.1',
          state: 'loaded',
          place: 'vram',
          use: { kind: 'job', jobId: 'job_0123456789', loras: 0 },
        }),
      ],
      [
        ['memory-info', 'Памʼять: Qwen-Image 2.1 у VRAM', false],
        ['unload-all', 'Усе з памʼяті | іде генерація', false],
      ],
    ],
    [
      'a part being moved greys «Усе з памʼяті» with the change in progress',
      [partOf({ name: 'Qwen-Image 2.1', state: 'unloading', place: 'vram' })],
      [
        ['memory-info', 'Памʼять: Qwen-Image 2.1 у VRAM', false],
        ['unload-all', 'Усе з памʼяті | іде зміна памʼяті', false],
      ],
    ],
  ])('words the memory rows for %s', (_name, parts, expected) => {
    expect(memoryRows({ ...IDLE, memory: memoryOf(parts) })).toEqual(expected);
  });

  it('names a part the engine holds with no file and no class by the tray’s own word, in either language', async () => {
    const unnamed = partOf({
      name: 'model',
      unnamed: true,
      untracked: true,
      chosen: false,
      state: 'loaded',
      place: 'vram',
      vramMb: 900,
    });
    for (const language of ['uk', 'en'] as const) {
      await setShellLanguage(language);
      const text = words().tray;
      expect(memoryRows({ ...IDLE, memory: memoryOf([unnamed]) })[0]).toEqual([
        'memory-info',
        text.info([text.held(text.unnamedPart, text.place.vram)]),
        false,
      ]);
    }
    expect(uk.shell.tray.unnamedPart).toBe(uk.common.modelNoun);
    await setShellLanguage('uk');
  });

  it('hides the memory rows and the stop row with no server, but still offers a restart, the support report and quit', () => {
    expect(shape({ ...IDLE, memory: undefined })).toEqual([
      'open-studio',
      'open-browser',
      '-',
      'restart-backend',
      'support-report',
      '-',
      'toggle-autostart',
      '-',
      'quit',
    ]);
  });

  it('hides the autostart toggle when the shell cannot set it, and shows its state otherwise', () => {
    expect(shape({ ...IDLE, autostart: undefined })).not.toContain('toggle-autostart');
    const on = buildTrayMenu({ ...IDLE, autostart: true }).find(
      (item) => item.kind === 'item' && item.id === 'toggle-autostart',
    );
    expect(on).toMatchObject({ checked: true, enabled: true });
    const off = buildTrayMenu(IDLE).find(
      (item) => item.kind === 'item' && item.id === 'toggle-autostart',
    );
    expect(off).toMatchObject({ checked: false });
  });

  it('disables a restart and a stop while one is running', () => {
    const items = buildTrayMenu({ ...IDLE, working: true });
    const enabled = (id: string): boolean | undefined => {
      const item = items.find((row) => row.kind === 'item' && row.id === id);
      return item?.kind === 'item' ? item.enabled : undefined;
    };
    expect(enabled('restart-backend')).toBe(false);
    expect(enabled('stop-backend')).toBe(false);
    expect(enabled('quit')).toBe(true);
  });

  it('never starts, ends or doubles a separator', () => {
    for (const memory of [undefined, memoryOf(), memoryOf([partOf({ name: 'Qwen' })])]) {
      for (const autostart of [undefined, true]) {
        const ids = shape({ memory, autostart, working: false });
        expect(ids[0]).not.toBe('-');
        expect(ids.at(-1)).not.toBe('-');
        expect(ids.join(' ')).not.toContain('- -');
      }
    }
  });
});
