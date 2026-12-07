import {
  AppError,
  BUILTIN_NEGATIVES,
  changedBuiltinNegatives,
  PRESET_KINDS,
} from '@onart/contracts';

import { requireProject } from '../../projects/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { autoName, textKey } from '../domain/text.ts';

import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { PresetRepository } from './ports.ts';
import type {
  Preset,
  PresetId,
  PresetKind,
  PresetRenameInput,
  PresetReorderInput,
  PresetRestoreResult,
  PresetSaveInput,
  PresetSaveResult,
  PresetsListInput,
  PresetUpdateInput,
  PresetUpdateRefusal,
  ProjectId,
} from '@onart/contracts';

/** What the preset use cases need. */
export interface PresetDeps {
  presets: PresetRepository;
  /** Proves the project a text is saved for. */
  projects: Pick<ProjectRepository, 'findById'>;
  ids: IdGen;
  /** Gets `library.changed { kind }` after every change. */
  bus: EventBus;
  clock: Clock;
}

/** The name a text with no word at all gets, by kind. */
const FALLBACK_NAME: Record<PresetKind, string> = {
  prompt: 'Prompt',
  negative: 'Negative',
  style: 'Style',
};

const changed = (bus: EventBus, kind: PresetKind): void => {
  bus.publish({ type: 'library.changed', data: { kind } });
};

const find = (presets: PresetRepository, id: PresetId): Preset => {
  const preset = presets.findById(id);
  if (preset === undefined) {
    throw new AppError('NOT_FOUND', `No saved text ${id}`, { details: { id } });
  }
  return preset;
};

/** How many saved texts of any kind the project owns: its delete takes them for good. */
export const projectTextCount = (presets: PresetRepository, projectId: ProjectId): number =>
  PRESET_KINDS.reduce(
    (total, kind) =>
      total + presets.list(kind, projectId).filter((one) => one.projectId === projectId).length,
    0,
  );

/** Whether the project owns a saved text of any kind: `projects.delete`'s `ifEmpty` counts them. */
export const projectHoldsTexts = (presets: PresetRepository, projectId: ProjectId): boolean =>
  projectTextCount(presets, projectId) > 0;

/** Answers `presets.list`. */
export type ListPresets = (input: PresetsListInput) => Preset[];

/** Builds `presets.list`: the chips of one kind in their order, the project's own first when `projectId` is given, then the global ones. */
export const makeListPresets =
  ({ presets }: Pick<PresetDeps, 'presets'>): ListPresets =>
  ({ kind, projectId }) =>
    presets.list(kind, projectId);

/** Answers `presets.save`. */
export type SavePreset = (input: PresetSaveInput) => PresetSaveResult;

/**
 * Builds `presets.save`: stores the trimmed text after the last chip of its kind, named by the
 * input or else from its first meaningful words (≤ 24 characters, cut at a word). A text
 * already saved in that kind and place (global, or the same project) — built-ins included, compared ignoring letter case and
 * runs of whitespace — is not added: the answer is the existing preset with `duplicate: true` (a given
 * name or `index` is then ignored) and no event goes out. With `index` the chip lands at that place of its place in the same
 * step (the undo of a delete). With `projectId` the text is the project's own.
 * @throws {AppError} `NOT_FOUND` for an unknown `projectId`.
 */
export const makeSavePreset =
  ({ presets, projects, ids, bus }: PresetDeps): SavePreset =>
  ({ kind, projectId, text, name, index, fallback }) => {
    if (projectId !== undefined) {
      requireProject(projects, projectId);
    }
    const clean = text.trim();
    const key = textKey(clean);
    const existing = presets
      .list(kind, projectId)
      .find((preset) => preset.projectId === projectId && textKey(preset.text) === key);
    if (existing !== undefined) {
      return { preset: existing, duplicate: true };
    }
    const preset: Preset = {
      id: ids.next('preset'),
      kind,
      name: name ?? autoName(clean, fallback ?? FALLBACK_NAME[kind]),
      text: clean,
      ...(projectId === undefined ? {} : { projectId }),
      builtin: false,
    };
    presets.insert(preset, index);
    changed(bus, kind);
    return { preset, duplicate: false };
  };

/** Answers `presets.rename`. */
export type RenamePreset = (input: PresetRenameInput) => Preset;

/**
 * Builds `presets.rename`: any saved text, a built-in negative too. Names need not be unique.
 * @throws {AppError} `NOT_FOUND` for an unknown id.
 */
export const makeRenamePreset =
  ({ presets, bus }: Pick<PresetDeps, 'presets' | 'bus'>): RenamePreset =>
  ({ id, name }) => {
    const preset = find(presets, id);
    presets.rename(id, name);
    changed(bus, preset.kind);
    return { ...preset, name };
  };

/** Answers `presets.update`. */
export type UpdatePreset = (input: PresetUpdateInput) => Preset;

/**
 * Builds `presets.update`: writes the trimmed text into a saved text of the user's own and keeps its
 * name, kind and place; a built-in negative keeps its text (`presets.rename` and `presets.delete` still act on it, `presets.restoreBuiltin` makes it
 * again). A text another preset
 * of the kind and the same project (or both global) holds (compared like `presets.save` does: letter case and whitespace runs ignored) is
 * refused; the preset's own text in another spelling is fine.
 * @throws {AppError} `NOT_FOUND` for an unknown id; `CONFLICT` with `details { reason: 'builtin', id }` for a built-in negative, and with
 *   `details { reason: 'duplicate', id }` (the other preset) for a text of the kind already held.
 */
export const makeUpdatePreset =
  ({ presets, bus }: Pick<PresetDeps, 'presets' | 'bus'>): UpdatePreset =>
  ({ id, text }) => {
    const preset = find(presets, id);
    if (preset.builtin) {
      throw conflictRefusal('builtin', `The built-in text ${id} keeps its text`, {
        id,
      } satisfies Omit<PresetUpdateRefusal, 'reason'>);
    }
    const clean = text.trim();
    const key = textKey(clean);
    const other = presets
      .list(preset.kind, preset.projectId)
      .find(
        (one) => one.id !== id && one.projectId === preset.projectId && textKey(one.text) === key,
      );
    if (other !== undefined) {
      throw conflictRefusal(
        'duplicate',
        `Another saved text already holds this text (${other.id})`,
        { id: other.id } satisfies Omit<PresetUpdateRefusal, 'reason'>,
      );
    }
    presets.setText(id, clean);
    changed(bus, preset.kind);
    return { ...preset, text: clean };
  };

/** Answers `presets.delete`. */
export type DeletePreset = (input: { id: PresetId }) => { id: PresetId };

/**
 * Builds `presets.delete`: removes a saved text for good, a built-in negative too (`presets.restoreBuiltin` makes it again).
 * @throws {AppError} `NOT_FOUND` for an unknown id.
 */
export const makeDeletePreset =
  ({ presets, bus }: Pick<PresetDeps, 'presets' | 'bus'>): DeletePreset =>
  ({ id }) => {
    const preset = find(presets, id);
    presets.remove(id);
    changed(bus, preset.kind);
    return { id };
  };

/** The place of each built-in negative in the shipped order. */
const BUILTIN_PLACE: ReadonlyMap<PresetId, number> = new Map(
  BUILTIN_NEGATIVES.map((original, index) => [original.id, index]),
);

/** Answers `presets.restoreBuiltin`. */
export type RestoreBuiltinNegatives = () => PresetRestoreResult;

/**
 * Builds `presets.restoreBuiltin`: each of the seven built-in negatives that is gone is made again at its own place among the
 * global negatives, and each one that was renamed or edited gets its shipped name and text back. The user's own texts and the order of
 * the rest stay. One `library.changed` follows when anything was written.
 */
export const makeRestoreBuiltinNegatives =
  ({ presets, bus }: Pick<PresetDeps, 'presets' | 'bus'>): RestoreBuiltinNegatives =>
  () => {
    const restored: PresetId[] = [];
    for (const original of changedBuiltinNegatives(presets.list('negative'))) {
      if (presets.findById(original.id) === undefined) {
        presets.insert(
          {
            id: original.id,
            kind: 'negative',
            name: original.name,
            text: original.text,
            builtin: true,
          },
          BUILTIN_PLACE.get(original.id),
        );
      } else {
        presets.rename(original.id, original.name);
        presets.setText(original.id, original.text);
      }
      restored.push(original.id);
    }
    if (restored.length > 0) {
      changed(bus, 'negative');
    }
    return { restored };
  };

/** Gives the saved texts of one project to another (a workspace delete into one project). */
export type MoveProjectTexts = (from: ProjectId, to: ProjectId) => void;

/**
 * Builds the move of a project's saved texts into another (`PresetRepository.moveToProject`: a text the target already holds is
 * dropped), then `library.changed` for every kind, so a window that lists either project's texts reads them again.
 */
export const makeMoveProjectTexts =
  ({ presets, bus }: Pick<PresetDeps, 'presets' | 'bus'>): MoveProjectTexts =>
  (from, to) => {
    presets.moveToProject(from, to);
    for (const kind of PRESET_KINDS) {
      changed(bus, kind);
    }
  };

/** Answers `presets.reorder`. */
export type ReorderPresets = (input: PresetReorderInput) => Preset[];

/**
 * Builds `presets.reorder`: `ids` go first in the given order, the presets of the kind that it
 * leaves out follow in their current order.
 * @throws {AppError} `INVALID_INPUT` for an id twice or one that is not a preset of this kind.
 */
export const makeReorderPresets =
  ({ presets, bus }: Pick<PresetDeps, 'presets' | 'bus'>): ReorderPresets =>
  ({ kind, projectId, ids }) => {
    const current = presets.list(kind, projectId);
    const known = new Set(current.map((preset) => preset.id));
    const seen = new Set<PresetId>();
    for (const id of ids) {
      if (!known.has(id) || seen.has(id)) {
        throw new AppError(
          'INVALID_INPUT',
          seen.has(id) ? `${id} is listed twice` : `${id} is not a ${kind} preset`,
          { details: { kind, id } },
        );
      }
      seen.add(id);
    }
    presets.reorder(kind, [
      ...ids,
      ...current.map((preset) => preset.id).filter((id) => !seen.has(id)),
    ]);
    changed(bus, kind);
    return presets.list(kind, projectId);
  };
