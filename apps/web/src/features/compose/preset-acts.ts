import { ActEnded, ActRefused, liveId, replaceId, swapFlips } from '../../shared/lib/index.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { ActFlip } from '../../shared/lib/index.ts';
import type { Preset, PresetId } from '@onart/contracts';

/** What the flips of a saved text's row need. */
export interface PresetIo {
  client: StudioClient;
  /** Reads the saved texts again. */
  refresh: () => Promise<void>;
}

/** The saved text `id` of `kind` as the studio has it now (a project's own text is looked for in its project); one that is gone ends the row. */
async function presetNow(
  io: PresetIo,
  { kind, projectId }: Pick<Preset, 'kind' | 'projectId'>,
  id: PresetId,
): Promise<Preset> {
  const found = (
    await io.client.presets.list({ kind, ...(projectId === undefined ? {} : { projectId }) })
  ).find((one) => one.id === id);
  if (found === undefined) {
    throw new ActEnded();
  }
  return found;
}

/**
 * The sides of a saved text's row, made by a save or put back by a delete: `saved` is the text as it was stored, `at` the place
 * it had among the texts of its kind and place (global, or its project; a save from the end, a delete from where it stood). Undo deletes it, redo saves it again (the studio gives a new id,
 * which the id map hands to the rows made after this one).
 */
export function presetSaveFlips(
  io: PresetIo,
  saved: Preset,
  at?: number,
): { undo: ActFlip; redo: ActFlip } {
  return {
    undo: async () => {
      await io.client.presets.delete({ id: liveId(saved.id) });
      await io.refresh();
    },
    redo: async () => {
      const again = await io.client.presets.save({
        kind: saved.kind,
        ...(saved.projectId === undefined ? {} : { projectId: saved.projectId }),
        text: saved.text,
        name: saved.name,
        ...(at === undefined ? {} : { index: at }),
      });
      replaceId(saved.id, again.preset.id);
      await io.refresh();
    },
  };
}

/**
 * The sides of a delete's row: the opposite of {@link presetSaveFlips} (undo saves the text again at its old place, redo deletes what
 * stands now under its id).
 */
export function presetDeleteFlips(
  io: PresetIo,
  deleted: Preset,
  at: number,
): { undo: ActFlip; redo: ActFlip } {
  const flips = presetSaveFlips(io, deleted, at);
  return { undo: flips.redo, redo: flips.undo };
}

/**
 * The sides of an update's row: they swap the text the saved text holds now for the one it had. `refusal` words a refused write when it
 * can (another item already holds the text); the flip fails either way, so the row stays as it was.
 */
export function presetUpdateFlips(
  io: PresetIo,
  preset: Preset,
  refusal: (error: unknown) => string | null,
): { undo: ActFlip; redo: ActFlip } {
  return swapFlips<string>(preset.text, {
    read: async () => (await presetNow(io, preset, liveId(preset.id))).text,
    write: async (text) => {
      try {
        await io.client.presets.update({ id: liveId(preset.id), text });
      } catch (error) {
        const words = refusal(error);
        if (words !== null) {
          throw new ActRefused(words);
        }
        throw error;
      }
      await io.refresh();
    },
  });
}

/** The style chip as an update's row reads and writes it. */
export interface StyleChip {
  read: () => string;
  write: (text: string) => void;
}

/**
 * The sides of an update of the chosen style's saved text: the preset's flips first, then the chip follows the text
 * it moved to (`was` → `now`) when it still holds the other one; a chip the user changed meanwhile stays. A refused preset flip throws
 * before the chip moves, so the row stays as it was.
 */
export function chipFollowFlips(
  flips: { undo: ActFlip; redo: ActFlip },
  chip: StyleChip,
  was: string,
  now: string,
): { undo: ActFlip; redo: ActFlip } {
  const holds = (text: string): boolean => chip.read().trim() === text.trim();
  return {
    undo: async () => {
      await flips.undo();
      if (holds(now)) {
        chip.write(was);
      }
    },
    redo: async () => {
      await flips.redo();
      if (holds(was)) {
        chip.write(now);
      }
    },
  };
}

/** The sides of a rename's row: they swap the name the saved text holds now for the one it had. */
export function presetRenameFlips(io: PresetIo, preset: Preset): { undo: ActFlip; redo: ActFlip } {
  return swapFlips<string>(preset.name, {
    read: async () => (await presetNow(io, preset, liveId(preset.id))).name,
    write: async (name) => {
      await io.client.presets.rename({ id: liveId(preset.id), name });
      await io.refresh();
    },
  });
}
