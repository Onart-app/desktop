import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { recordAct, useActStore } from '../../shared/lib/index.ts';
import {
  presetDeleteFlips,
  presetRenameFlips,
  presetSaveFlips,
  presetUpdateFlips,
} from './preset-acts.ts';
import {
  profileDeleteFlips,
  profileRenameFlips,
  profileSaveFlips,
  profileUpdateFlips,
} from './profile-acts.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { PresetIo } from './preset-acts.ts';
import type { ProfileIo } from './profile-acts.ts';
import type { Preset, ProfileId, SavedProfile } from '@onart/contracts';

beforeEach(() => {
  setActivePinia(createPinia());
});

/** One step of the journal's boundary (Ctrl+Z, Ctrl+Shift+Z); the flip must go through. */
async function flip(direction: 'undo' | 'redo'): Promise<void> {
  expect((await useActStore().flipLatest(direction)).kind).toBe('done');
}

/** A library of saved profiles that hands out new ids from `first` (the id map is global, so each test counts from its own base). */
function profileLibrary(first: number) {
  let counter = first;
  const rows: SavedProfile[] = [];
  const calls: string[] = [];
  const client = {
    profiles: {
      list: vi.fn(() => Promise.resolve(structuredClone(rows))),
      save: vi.fn((input: { model: string; name: string; values: SavedProfile['values'] }) => {
        counter += 1;
        const made = { ...input, id: `prf_${String(counter)}` } as SavedProfile;
        rows.push(made);
        calls.push(`save ${made.id}`);
        return Promise.resolve(structuredClone(made));
      }),
      update: vi.fn((input: { id: string; values: SavedProfile['values'] }) => {
        const row = rows.find((one) => one.id === input.id);
        if (row === undefined) {
          return Promise.reject(new Error('no profile'));
        }
        row.values = input.values;
        calls.push(`update ${input.id}`);
        return Promise.resolve(row);
      }),
      rename: vi.fn((input: { id: string; name: string }) => {
        const row = rows.find((one) => one.id === input.id);
        if (row !== undefined) {
          row.name = input.name;
        }
        calls.push(`rename ${input.id}`);
        return Promise.resolve(row);
      }),
      delete: vi.fn((input: { id: string }) => {
        rows.splice(
          rows.findIndex((one) => one.id === input.id),
          1,
        );
        calls.push(`delete ${input.id}`);
        return Promise.resolve(input);
      }),
    },
  } as unknown as StudioClient;
  const standing: string[] = [];
  const io: ProfileIo = {
    client,
    refresh: () => Promise.resolve(),
    leave: (id: ProfileId) => void standing.splice(0, standing.length, `left ${id}`),
    stand: (id: ProfileId) => void standing.splice(0, standing.length, id),
  };
  return { rows, calls, io, standing };
}

const VALUES = { steps: 20, cfg: 4, cfgWithNegative: 5 } as SavedProfile['values'];
const MORE = { ...VALUES, steps: 30 };

describe('the library acts enter the history through the id map', () => {
  it('a profile: an update row finds its profile after the delete before it was undone', async () => {
    const { rows, calls, io, standing } = profileLibrary(100);
    const input = { model: 'm1', name: 'Mine', values: VALUES };
    const created = await io.client.profiles.save(input);
    recordAct({ mark: 'setting', label: 'save', ...profileSaveFlips(io, created, input) });
    await io.client.profiles.update({ id: created.id, values: MORE });
    recordAct({
      mark: 'setting',
      label: 'update',
      ...profileUpdateFlips(io, { ...created, values: MORE }, VALUES),
    });
    await io.client.profiles.delete({ id: created.id });
    recordAct({
      mark: 'setting',
      label: 'delete',
      ...profileDeleteFlips(io, { ...created, values: MORE }),
    });

    await flip('undo');
    const restored = rows[0]?.id ?? '';
    expect(restored).not.toBe(created.id);
    expect(standing[0]).toBe(restored);
    // the update's row, older than the delete, writes into the profile that stands now
    await flip('undo');
    expect(calls.at(-1)).toBe(`update ${restored}`);
    expect(rows[0]?.values.steps).toBe(20);
    // the way forward: the update, then the delete, which deletes the new id and moves the panel off it
    await flip('redo');
    await flip('redo');
    expect(rows).toHaveLength(0);
    expect(standing[0]).toBe(`left ${restored}`);
  });

  it('a profile: a rename swaps the name, a save is undone by deleting and redone by saving again', async () => {
    const { rows, io } = profileLibrary(200);
    const input = { model: 'm1', name: 'Mine', values: VALUES };
    const created = await io.client.profiles.save(input);
    recordAct({ mark: 'setting', label: 'save', ...profileSaveFlips(io, created, input) });
    await io.client.profiles.rename({ id: created.id, name: 'Other' });
    recordAct({ mark: 'setting', label: 'rename', ...profileRenameFlips(io, created) });
    await flip('undo');
    expect(rows[0]?.name).toBe('Mine');
    await flip('redo');
    expect(rows[0]?.name).toBe('Other');
    await flip('undo');
    await flip('undo');
    expect(rows).toHaveLength(0);
    await flip('redo');
    expect(rows).toHaveLength(1);
  });

  it('a saved text: save, rename, update and delete flip in the order of the journal', async () => {
    let counter = 0;
    const rows: Preset[] = [];
    const seen: string[] = [];
    const client = {
      presets: {
        list: vi.fn(() => Promise.resolve(structuredClone(rows))),
        save: vi.fn((input: { kind: 'prompt'; text: string; name?: string; index?: number }) => {
          counter += 1;
          const made = {
            ...input,
            id: `pre_${String(counter)}`,
            builtin: false,
          } as unknown as Preset;
          rows.splice(input.index ?? rows.length, 0, made);
          seen.push(`save@${String(input.index)}`);
          return Promise.resolve({ preset: structuredClone(made), duplicate: false });
        }),
        update: vi.fn((input: { id: string; text: string }) => {
          const row = rows.find((one) => one.id === input.id);
          if (row !== undefined) {
            row.text = input.text;
          }
          seen.push(`update ${input.id}`);
          return Promise.resolve(row);
        }),
        rename: vi.fn((input: { id: string; name: string }) => {
          const row = rows.find((one) => one.id === input.id);
          if (row !== undefined) {
            row.name = input.name;
          }
          return Promise.resolve(row);
        }),
        delete: vi.fn((input: { id: string }) => {
          rows.splice(
            rows.findIndex((one) => one.id === input.id),
            1,
          );
          seen.push(`delete ${input.id}`);
          return Promise.resolve(input);
        }),
      },
    } as unknown as StudioClient;
    const io: PresetIo = { client, refresh: () => Promise.resolve() };
    const { preset } = await client.presets.save({ kind: 'prompt', text: 'a', name: 'One' });
    recordAct({ mark: 'setting', label: 'save', ...presetSaveFlips(io, preset) });
    await client.presets.update({ id: preset.id, text: 'b' });
    recordAct({
      mark: 'setting',
      label: 'update',
      ...presetUpdateFlips(io, { ...preset, text: 'a' }, () => null),
    });
    await client.presets.rename({ id: preset.id, name: 'Two' });
    recordAct({ mark: 'setting', label: 'rename', ...presetRenameFlips(io, preset) });

    await flip('undo');
    expect(rows[0]?.name).toBe('One');
    await flip('undo');
    expect(rows[0]?.text).toBe('a');
    // a new act wipes the two grey rows; the delete of the text is undone to the place it had, with a new id the save before it still finds
    await client.presets.delete({ id: preset.id });
    recordAct({ mark: 'setting', label: 'delete', ...presetDeleteFlips(io, preset, 0) });
    await flip('undo');
    expect(seen.at(-1)).toBe('save@0');
    expect(rows[0]?.id).not.toBe(preset.id);
    await flip('undo');
    expect(rows).toHaveLength(0);
  });
});
