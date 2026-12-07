import { ActEnded, liveId, recordAct, replaceId, swapFlips } from '../../shared/lib/index.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { ActFlip } from '../../shared/lib/index.ts';
import type { ProfileId, ProfileSaveInput, ProfileValues, SavedProfile } from '@onart/contracts';

/** What the flips of a profile act need from the panel. */
export interface ProfileIo {
  client: StudioClient;
  /** Reads the profiles again. */
  refresh: () => Promise<void>;
  /** The panel stands on the profile `id` or not: moves it to the model's default when it does (the profile is gone). */
  leave: (id: ProfileId) => void;
  /** Makes the panel stand on the profile `id` of `model` (the key it carries), only while it shows that model: another model's key would cost the panel its numbers. */
  stand: (id: ProfileId, model: string) => void;
}

/** The profile `id` of `model` as the studio has it now; one that is gone ends the row. */
async function profileNow(io: ProfileIo, model: string, id: ProfileId): Promise<SavedProfile> {
  const found = (await io.client.profiles.list({ model })).find((one) => one.id === id);
  if (found === undefined) {
    throw new ActEnded();
  }
  return found;
}

/** Puts a profile's act in the history, marked as a profile's (the icon its row wears). */
export function recordProfileAct(label: string, flips: { undo: ActFlip; redo: ActFlip }): void {
  recordAct({ label, mark: 'profile', ...flips });
}

/**
 * The two sides of a saved profile's row: undo deletes it (the panel moves off it), redo saves it again from the same input.
 * The studio gives the new save a new id; the id map (`replaceId`) lets the rows made after this one find the profile.
 */
export function profileSaveFlips(
  io: ProfileIo,
  created: SavedProfile,
  input: ProfileSaveInput,
): { undo: ActFlip; redo: ActFlip } {
  return {
    undo: async () => {
      const id = liveId(created.id);
      await io.client.profiles.delete({ id });
      io.leave(id);
      await io.refresh();
    },
    redo: async () => {
      const again = await io.client.profiles.save(input);
      replaceId(created.id, again.id);
      await io.refresh();
      io.stand(again.id, input.model);
    },
  };
}

/** The sides of an update's row: they swap the values the profile holds now for the ones it had (a profile saved again is found by the id map). */
export function profileUpdateFlips(
  io: ProfileIo,
  row: SavedProfile,
  before: ProfileValues,
): { undo: ActFlip; redo: ActFlip } {
  return swapFlips<ProfileValues>(before, {
    read: async () => (await profileNow(io, row.model, liveId(row.id))).values,
    write: async (values) => {
      await io.client.profiles.update({ id: liveId(row.id), values });
      await io.refresh();
    },
  });
}

/** The sides of a rename's row: they swap the name the profile holds now for the one it had. */
export function profileRenameFlips(
  io: ProfileIo,
  row: SavedProfile,
): { undo: ActFlip; redo: ActFlip } {
  return swapFlips<string>(row.name, {
    read: async () => (await profileNow(io, row.model, liveId(row.id))).name,
    write: async (name) => {
      await io.client.profiles.rename({ id: liveId(row.id), name });
      await io.refresh();
    },
  });
}

/**
 * The sides of a delete's row: undo saves the profile again (a new id: the id map and the panel's key follow it), redo deletes what
 * stands now under its id.
 */
export function profileDeleteFlips(
  io: ProfileIo,
  row: SavedProfile,
): { undo: ActFlip; redo: ActFlip } {
  return {
    undo: async () => {
      const restored = await io.client.profiles.save({
        model: row.model,
        name: row.name,
        values: row.values,
      });
      replaceId(row.id, restored.id);
      await io.refresh();
      io.stand(restored.id, row.model);
    },
    redo: async () => {
      const id = liveId(row.id);
      await io.client.profiles.delete({ id });
      io.leave(id);
      await io.refresh();
    },
  };
}
