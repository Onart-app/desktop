// The library module's fakes: in-memory profiles and presets.

import { PRESET_KINDS } from '@onart/contracts';

import { textKey } from '../domain/text.ts';

import type { PresetRepository, ProfileRepository } from '../application/ports.ts';
import type { Preset, SavedProfile } from '@onart/contracts';

/** The `rename` and `remove` of a memory store over `rows`, shared by both fakes. */
const renameAndRemove = (rows: { id: string; name: string }[]) => ({
  rename: (id: string, name: string): void => {
    const index = rows.findIndex((row) => row.id === id);
    const row = rows[index];
    if (row !== undefined) {
      rows[index] = { ...row, name };
    }
  },
  remove: (id: string): void => {
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) {
      rows.splice(index, 1);
    }
  },
});

/** An in-memory `ProfileRepository`; `rows` is what it keeps, in insert order. */
interface MemoryProfiles extends ProfileRepository {
  readonly rows: SavedProfile[];
}

/** Builds an empty `MemoryProfiles`. */
export const makeMemoryProfiles = (): MemoryProfiles => {
  const rows: SavedProfile[] = [];
  return {
    rows,
    list: (model) => rows.filter((row) => model === undefined || row.model === model),
    findById: (id) => rows.find((row) => row.id === id),
    insert: (profile) => {
      rows.push(profile);
    },
    ...renameAndRemove(rows),
    setValues: (id, values) => {
      const index = rows.findIndex((row) => row.id === id);
      const row = rows[index];
      if (row !== undefined) {
        rows[index] = { ...row, values };
      }
    },
  };
};

/** An in-memory `PresetRepository`; `rows` is what it keeps, in order across both kinds. */
interface MemoryPresets extends PresetRepository {
  readonly rows: Preset[];
}

/** Builds a `MemoryPresets` holding `initial` (e.g. built-ins), in the given order. */
export const makeMemoryPresets = (initial: readonly Preset[] = []): MemoryPresets => {
  const rows: Preset[] = [...initial];
  return {
    rows,
    list: (kind, projectId) => {
      const ofKind = rows.filter((row) => row.kind === kind);
      return [
        ...(projectId === undefined ? [] : ofKind.filter((row) => row.projectId === projectId)),
        ...ofKind.filter((row) => row.projectId === undefined),
      ];
    },
    findById: (id) => rows.find((row) => row.id === id),
    insert: (preset, index) => {
      const same = rows.filter(
        (row) => row.kind === preset.kind && row.projectId === preset.projectId,
      );
      const before = index === undefined ? undefined : same[index];
      if (before === undefined) {
        rows.push(preset);
      } else {
        rows.splice(rows.indexOf(before), 0, preset);
      }
    },
    ...renameAndRemove(rows),
    setText: (id, text) => {
      const index = rows.findIndex((row) => row.id === id);
      const row = rows[index];
      if (row !== undefined) {
        rows[index] = { ...row, text };
      }
    },
    moveToProject: (from, to) => {
      for (const kind of PRESET_KINDS) {
        const held = new Set(
          rows
            .filter((row) => row.kind === kind && row.projectId === to)
            .map((row) => textKey(row.text)),
        );
        for (const row of rows.filter((one) => one.kind === kind && one.projectId === from)) {
          rows.splice(rows.indexOf(row), 1);
          if (!held.has(textKey(row.text))) {
            held.add(textKey(row.text));
            rows.push({ ...row, projectId: to });
          }
        }
      }
    },
    reorder: (_kind, ids) => {
      const others = rows.filter((row) => !ids.includes(row.id));
      const ordered = ids.flatMap((id) => rows.filter((row) => row.id === id));
      rows.splice(0, rows.length, ...others, ...ordered);
    },
  };
};
