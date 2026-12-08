import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { diffusion, encoder, helper, heldIn } from '../../testing/memory-parts.ts';
import { tipOf } from './memory-tip.ts';
import { fitRow, lineOf, rowOf } from './memory-rows.ts';

import type { MemoryPart } from '@onart/contracts';

const AT = '2026-10-17T10:00:00.000Z';
const NO_ROOM = { needMb: 8400, freeMb: 4400, canOffload: false };

describe('the window rows (the state table; the two buttons)', () => {
  /** The place button as a test reads it: its tooltip, glyph, chosen place and the reason it is refused (null when it works). */
  type PlaceFace = [label: string, icon: string, chosen: string, disabled: string | null];
  /** The memory button as a test reads it: its act, tooltip, glyph, the reason it is refused, and whether it shows at rest. */
  type MemoryFace = [
    act: string,
    label: string,
    icon: string,
    disabled: string | null,
    rest: boolean,
  ];
  /** What a row must say: line 2 whole, its tone and its buttons. */
  interface Case {
    name: string;
    part: MemoryPart;
    /** Line 2 whole: the size first, then the place or state word and the figures. */
    line: string;
    tone: string;
    place: PlaceFace | null;
    memory: MemoryFace | null;
    /** A stale helper's restart stands before the two buttons. */
    restart?: boolean;
    progress?: boolean;
  }
  /** The same part with its place fixed to VRAM (the default of the fake is «Авто»). */
  const vramAt = (part: MemoryPart): MemoryPart => ({ ...part, where: 'vram' });
  const AT_VRAM: PlaceFace = ['Місце: VRAM', 'gpu', 'vram', null];
  const AT_AUTO: PlaceFace = ['Місце: Авто', 'memory-auto', 'auto', null];
  const ON_ITS_WAY: PlaceFace = ['Місце: Авто', 'memory-auto', 'auto', 'іде завантаження'];
  const LOAD: MemoryFace = ['load', 'У памʼять', 'download', null, false];
  const STOP_LOAD: MemoryFace = ['cancel', 'Зупинити', 'close', null, true];
  const UNLOAD: MemoryFace = ['unload', 'З памʼяті', 'upload', null, true];
  const cases: Case[] = [
    {
      name: 'absent at a fixed place: the place button says it, the load follows it',
      part: vramAt(diffusion),
      line: '6,7GB',
      tone: 'tertiary',
      place: AT_VRAM,
      memory: LOAD,
    },
    {
      name: 'absent at «Авто»',
      part: diffusion,
      line: '6,7GB',
      tone: 'tertiary',
      place: AT_AUTO,
      memory: LOAD,
    },
    {
      name: 'the group’s switch changes nothing in the row',
      part: { ...vramAt(diffusion), auto: true },
      line: '6,7GB',
      tone: 'tertiary',
      place: AT_VRAM,
      memory: LOAD,
    },
    {
      name: 'absent, a part on the CPU: no place button, its load alone',
      part: { ...encoder, device: 'cpu', where: 'ram' },
      line: '8,7GB',
      tone: 'tertiary',
      place: null,
      memory: LOAD,
    },
    {
      name: 'waiting for the lane: the place is refused, × stops the load',
      part: { ...diffusion, state: 'waiting' },
      line: '6,7GB | чекає черги',
      tone: 'busy',
      place: ON_ITS_WAY,
      memory: STOP_LOAD,
    },
    {
      name: 'loading into VRAM',
      part: {
        ...diffusion,
        state: 'loading',
        loading: { phase: 'vram', startedAt: AT, expectSec: 10, doneMb: 3100 },
      },
      line: 'переходить у VRAM | 3,0GB / 6,7GB',
      tone: 'busy',
      place: ON_ITS_WAY,
      memory: STOP_LOAD,
      progress: true,
    },
    {
      name: 'in VRAM at a fixed place: its unload shows at rest',
      part: heldIn(vramAt(diffusion)),
      line: '6,7GB',
      tone: 'plain',
      place: AT_VRAM,
      memory: UNLOAD,
    },
    {
      name: 'in VRAM at «Авто»: the place button says «Авто», line 2 where it is',
      part: heldIn(diffusion),
      line: '6,7GB',
      tone: 'plain',
      place: AT_AUTO,
      memory: UNLOAD,
    },
    {
      name: 'split at a fixed place: the choice stays the choice',
      part: heldIn(vramAt(encoder), { place: 'split', vramMb: 3174, ramMb: 5726 }),
      line: '3,1GB | 5,6GB',
      tone: 'plain',
      place: AT_VRAM,
      memory: UNLOAD,
    },
    {
      name: 'encoder on the CPU has no place button (it lives in RAM only)',
      part: heldIn(encoder, { device: 'cpu', place: 'ram', ramMb: 8900, where: 'ram' }),
      line: '8,7GB',
      tone: 'plain',
      place: null,
      memory: UNLOAD,
    },
    {
      name: 'absent and needed by waiting frames: the queue is said on the line',
      part: { ...vramAt(diffusion), neededBy: 2 },
      line: '6,7GB | потрібна для черги',
      tone: 'tertiary',
      place: AT_VRAM,
      memory: LOAD,
    },
    {
      name: 'offloading: no button',
      part: { ...diffusion, state: 'offloading', place: 'vram' },
      line: '6,7GB | переходить у RAM',
      tone: 'busy',
      place: null,
      memory: null,
    },
    {
      name: 'in use by a job: a move is allowed, leaving memory waits',
      part: heldIn(vramAt(diffusion), {
        use: { kind: 'job', jobId: 'job_0000000001', loras: 2 },
      }),
      line: '6,7GB',
      tone: 'plain',
      place: AT_VRAM,
      memory: ['unload', 'З памʼяті', 'upload', 'іде генерація', true],
    },
    {
      name: 'no room, other programs: the load is not refused until the status says so',
      part: {
        ...diffusion,
        room: { ...NO_ROOM, holders: [{ who: 'others', mb: 19_600, names: [] }] },
      },
      line: 'немає місця у VRAM',
      tone: 'plain',
      place: AT_AUTO,
      memory: LOAD,
    },
    {
      name: 'no room in RAM: the load is refused with its reason, the place stays pickable',
      part: { ...diffusion, room: { ...NO_ROOM, holders: [], note: 'no-ram' } },
      line: 'бракує RAM',
      // red is for errors: a lack of room is a state, in the same tone as «немає місця у VRAM»
      tone: 'plain',
      place: AT_AUTO,
      memory: ['load', 'У памʼять', 'download', 'бракує RAM', false],
    },
    {
      name: 'stale helper on the CPU: the restart stands before the unload',
      part: heldIn(helper, { stale: true, device: 'cpu', place: 'ram', ramMb: 9100, where: 'ram' }),
      line: '9,1GB',
      tone: 'plain',
      place: null,
      memory: UNLOAD,
      restart: true,
    },
    {
      name: 'helper fixed to RAM: it computes on the processor, and may go back to the video card',
      part: heldIn(helper, { place: 'ram', ramMb: 9100, vramMb: 0, where: 'ram' }),
      line: '9,1GB',
      tone: 'plain',
      place: ['Місце: Процесор', 'cpu', 'ram', null],
      memory: UNLOAD,
    },
    {
      name: 'parked helper, at «Авто»: out of memory until the next call, «У памʼять» brings it back',
      part: { ...helper, parked: true, placement: 'auto' },
      line: 'поза памʼяттю',
      tone: 'tertiary',
      place: AT_AUTO,
      memory: LOAD,
    },
    {
      name: 'failed: the load again',
      part: {
        ...diffusion,
        state: 'failed',
        error: { code: 'ENGINE_FAILED', message: 'файл пошкоджено' },
      },
      line: 'не завантажилось | збій рушія',
      tone: 'danger',
      place: AT_AUTO,
      memory: LOAD,
    },
  ];

  it('gives every state its line 2, tone, the two buttons and what shows at rest', () => {
    for (const { name, part, line, tone, place, memory, restart, progress } of cases) {
      const row = rowOf(part, new Date(AT).getTime() + 8000);
      expect([lineOf(row), row.tone], name).toEqual([line, tone]);
      const { place: placeButton, memory: memoryButton } = row.action;
      expect(
        placeButton === null
          ? null
          : [placeButton.label, placeButton.icon, placeButton.chosen, placeButton.disabled],
        name,
      ).toEqual(place);
      expect(
        memoryButton === null
          ? null
          : [
              memoryButton.act,
              memoryButton.label,
              memoryButton.icon,
              memoryButton.disabled,
              memoryButton.rest,
            ],
        name,
      ).toEqual(memory);
      expect(row.action.restart !== null, name).toBe(restart ?? false);
      expect(row.progress !== null, name).toBe(progress ?? false);
      // no cause and no clock on the line: they are the tooltip's
      expect(lineOf(row), name).not.toMatch(
        new RegExp(`\\d\\d:\\d\\d|${w().web.entities.memory.row.causes.auto}`),
      );
    }
  });

  it('offers the three places in the words of what the row says, and none to a part that computes on the processor', () => {
    const menu = (part: MemoryPart) =>
      rowOf(part).action.place?.options.map((option) => option.label);
    const { place } = w().web.entities.memory;
    expect(menu(vramAt(diffusion))).toEqual([place.auto, 'VRAM', 'RAM']);
    // the assistant says where it runs: the video card or the processor
    expect(menu(helper)).toEqual([place.auto, place.gpu, place.processor]);
    expect(rowOf({ ...encoder, device: 'cpu' }).action.place).toBeNull();
  });

  it('keeps the numbers of a refused load and the helper’s way back in the tooltip, off the line', () => {
    const refused = { ...diffusion, room: { ...NO_ROOM, holders: [] } };
    const tip = tipOf(refused, rowOf(refused), []).split('\n');
    expect(tip).toContain(w().web.entities.memory.row.needsApprox('8,2GB', '4,3GB'));
    const parked = { ...helper, parked: true, placement: 'auto' as const };
    expect(tipOf(parked, rowOf(parked), [])).toContain(w().web.entities.memory.row.returnsWithCall);
  });

  it('cuts the later figures of a line to the phone’s budget and keeps the size, the word and the first figure', () => {
    const row = rowOf({ ...diffusion, chosen: false, neededBy: 2 });
    const { row: words } = w().web.entities.memory;
    expect(lineOf(row)).toBe(`6,7GB | ${words.neededByQueue} | ${words.unchosen}`);
    const fit = fitRow(row, 28);
    expect(lineOf(fit)).toBe(`6,7GB | ${words.neededByQueue}`);
    expect([fit.lead, fit.word, fit.figures[0]]).toEqual([row.lead, row.word, row.figures[0]]);
  });

  it('keeps a held part’s facts off its line: only the icon and the weight stand there, the rest is the tooltip’s', () => {
    const used = heldIn(vramAt(diffusion), {
      chosen: false,
      use: { kind: 'job', jobId: 'job_0000000001', loras: 2 },
    });
    const row = rowOf(used);
    expect([lineOf(row), row.word, row.figures]).toEqual(['6,7GB', '', []]);
    expect(tipOf(used, row, []).split('\n')).toContain(
      `${w().web.entities.memory.working} | +2 LoRA | ${w().web.entities.memory.row.unchosen}`,
    );
  });
});
