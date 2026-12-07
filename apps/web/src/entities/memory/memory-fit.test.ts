import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeMemory, fakeMemoryPart } from '../../testing/fake-memory.ts';
import { toasts } from '../../shared/ui/index.ts';
import { enginePanelOf } from './engine-panel.ts';
import {
  fixedRefusals,
  fixedRefusalOfError,
  helperNoRoomReason,
  noRoomText,
  splitByRoom,
} from './memory-fit.ts';
import { useMemoryReadingStore } from './memory-reading.ts';
import { useMemoryWindowStore } from './memory-window.ts';
import { offerWaiting } from './offer-toast.ts';
import { rowOf } from './memory-rows.ts';

import type { MemoryPart } from '@onart/contracts';
import type { StudioClient } from '../../shared/api/index.ts';

const diffusion = fakeMemoryPart({
  key: 'StubUnet:0123456789abcdef',
  role: 'diffusion',
  name: 'Qwen-Image 2.1',
});
const encoder = fakeMemoryPart({
  key: 'TextEnc:1111111111111111',
  role: 'textEncoder',
  name: 'Кодувальник тексту',
});
const helper = fakeMemoryPart({ key: 'llm', role: 'llm', name: 'gemma-4-12b', sizeMb: 9300 });
const fixedVram = fakeMemoryPart({ key: 'Vae:2222222222222222', role: 'vae', name: 'VAE' });

/** The part with the status's verdict of a load per place. */
const stamped = (part: MemoryPart, vram: boolean, ram: boolean): MemoryPart => ({
  ...part,
  fit: { vram, ram },
});

/** The reason the row's «У памʼять» is refused, null while it can run. */
const loadReason = (part: MemoryPart): string | null => rowOf(part).action.memory?.disabled ?? null;

describe('a control that would load a part the memory is too short for says so before it is pressed', () => {
  it('refuses the row’s load by the verdict of the place it goes to', () => {
    // RAM takes the part but VRAM does not: a load at the chosen place RAM goes, one fixed to VRAM is refused in that place's words
    expect(loadReason(stamped({ ...diffusion, where: 'ram' }, false, true))).toBeNull();
    expect(loadReason(stamped({ ...diffusion, where: 'vram' }, false, true))).toBe(
      fixedRefusals().vram,
    );
    // neither place: the load is refused
    expect(loadReason(stamped(diffusion, false, false))).toBe(noRoomText());
  });

  it('never reads a part at «Авто» short of room by the strict VRAM verdict: it is judged on RAM, where it can always fall back', () => {
    const part = stamped(diffusion, false, true);
    expect(loadReason(part)).toBeNull();
    expect(splitByRoom(fakeMemory({ parts: [part] }), [part.key])).toEqual({
      go: [part.key],
      short: [],
    });
  });

  it('leaves everything enabled when the status gives no verdict (the turn decides)', () => {
    expect(loadReason(diffusion)).toBeNull();
  });

  it('keeps a held part’s unload enabled when nothing is stamped', () => {
    const held: MemoryPart = { ...diffusion, state: 'loaded', place: 'vram', vramMb: 6900 };
    expect(rowOf(held).action.memory?.disabled).toBeNull();
  });

  it('judges a load at the part’s own place: «Авто» on RAM, a fixed place on its verdict, RAM for the CPU', () => {
    const memory = fakeMemory({
      parts: [
        stamped(diffusion, false, true),
        stamped({ ...encoder, where: 'ram' }, false, true),
        stamped({ ...helper, device: 'cpu' }, false, true),
        stamped({ ...fixedVram, where: 'vram' }, false, true),
      ],
    });
    expect(
      splitByRoom(
        memory,
        memory.parts.map((part) => part.key),
      ),
    ).toEqual({
      go: [diffusion.key, encoder.key, helper.key],
      short: [fixedVram.key],
    });
  });

  it('refuses the engine block’s «Потрібне в памʼять» when the memory has no room for any part the frames need', () => {
    const waiting = { ...stamped(diffusion, false, false), neededBy: 1 };
    const exit = {
      engine: {
        state: 'stopped' as const,
        absent: null,
        alert: { by: 'crash' as const, at: '2026-10-17T09:59:00.000Z', waiting: 1 },
      },
    };
    const panel = (part: MemoryPart) =>
      enginePanelOf(fakeMemory({ ...exit, parts: [part] }), {
        pc: true,
        lost: false,
        calling: null,
        version: null,
      });
    expect(panel(waiting).linkOff).toBe(noRoomText());
    expect(panel({ ...waiting, fit: undefined }).linkOff).toBeNull();
  });

  it('words a refused fixed place in its own sentence and keeps the general one for «Авто»', () => {
    const fixedRow = (note: 'no-vram' | 'no-ram') =>
      rowOf({
        ...diffusion,
        where: note === 'no-ram' ? 'ram' : 'vram',
        room: { needMb: 8400, freeMb: 4400, canOffload: false, holders: [], note, fixed: true },
      }).word;
    const lower = (text: string): string => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
    expect(fixedRow('no-vram')).toBe(lower(w().web.entities.memory.fit.vram));
    expect(fixedRow('no-ram')).toBe(lower(w().web.entities.memory.fit.ram));
    expect(
      rowOf({
        ...diffusion,
        room: { needMb: 8400, freeMb: 4400, canOffload: false, holders: [] },
      }).word,
    ).toBe(w().web.entities.memory.row.noRoomHere);
  });

  it('reads a failed job’s fixed-place refusal from the room in its error, and no other failure', () => {
    const room = { needMb: 8400, freeMb: 4400, canOffload: false, holders: [], note: 'no-vram' };
    expect(
      fixedRefusalOfError({ details: { reason: 'no-room', room: { ...room, fixed: true } } }),
    ).toBe(fixedRefusals().vram);
    expect(fixedRefusalOfError({ details: { reason: 'no-room', room } })).toBeNull();
    expect(fixedRefusalOfError(undefined)).toBeNull();
  });

  it('names the helper’s verdict for «Спробувати знову» and the helper’s toast, and none without one', () => {
    // at «Авто» the helper starts on the card, else on the processor: only both verdicts stop it
    expect(helperNoRoomReason(fakeMemory({ parts: [stamped(helper, false, false)] }))).toBe(
      noRoomText(),
    );
    expect(helperNoRoomReason(fakeMemory({ parts: [stamped(helper, false, true)] }))).toBeNull();
    expect(helperNoRoomReason(fakeMemory({ parts: [stamped(helper, true, false)] }))).toBeNull();
    expect(
      helperNoRoomReason(
        fakeMemory({ parts: [stamped({ ...helper, where: 'vram' }, false, true)] }),
      ),
    ).toBe(fixedRefusals().vram);
    expect(helperNoRoomReason(fakeMemory({ parts: [helper] }))).toBeNull();
    expect(helperNoRoomReason(undefined)).toBeNull();
  });
});

describe('the offer of a submit that waits for its model', () => {
  const load = vi.fn(() => Promise.resolve({ started: [], refused: [] }));
  const client = { memory: { load } } as unknown as StudioClient;

  beforeEach(() => {
    setActivePinia(createPinia());
    load.mockClear();
  });

  it('sends no load when the reading says no part has room: its button opens the memory window', () => {
    useMemoryReadingStore().take(fakeMemory({ parts: [stamped(diffusion, false, false)] }));
    offerWaiting({ keys: [diffusion.key], offer: 'vram' }, client);
    toasts.at(-1)?.action?.run();
    expect(load).not.toHaveBeenCalled();
    expect(useMemoryWindowStore().open).toBe(true);
  });

  it('sends the load when the reading has room', () => {
    useMemoryReadingStore().take(fakeMemory({ parts: [stamped(encoder, true, true)] }));
    offerWaiting({ keys: [encoder.key], offer: 'vram' }, client);
    toasts.at(-1)?.action?.run();
    expect(load).toHaveBeenCalledOnce();
  });
});
