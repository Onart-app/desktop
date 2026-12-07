import type {
  ModelId,
  Preset,
  PresetId,
  PresetKind,
  ProjectId,
  SavedProfile,
} from '@onart/contracts';

/** The user's saved profiles (infra: SQLite, `profiles` table). Synchronous like the repositories. */
export interface ProfileRepository {
  /** Oldest first; the profiles of `model` when given. */
  list(model?: ModelId): SavedProfile[];
  findById(id: SavedProfile['id']): SavedProfile | undefined;
  insert(profile: SavedProfile): void;
  rename(id: SavedProfile['id'], name: string): void;
  /** Replaces the stored panel values of a profile; its name, model and date stay. */
  setValues(id: SavedProfile['id'], values: SavedProfile['values']): void;
  remove(id: SavedProfile['id']): void;
}

/** The saved prompts, negatives and styles (infra: SQLite, `presets` table), ordered within their kind. */
export interface PresetRepository {
  /**
   * The presets of `kind` in their order: with `projectId` the project's own first, then the global ones (those with no
   * project); without it only the global ones.
   */
  list(kind: PresetKind, projectId?: ProjectId): Preset[];
  findById(id: PresetId): Preset | undefined;
  /**
   * Adds `preset` after the last one of its kind and place (the preset's project, or the global ones), or at `index` (0 =
   * first of that place) in the same step when given: the row and the order land together or not at all. An `index` past
   * the end is the end.
   */
  insert(preset: Preset, index?: number): void;
  rename(id: PresetId, name: string): void;
  /** Writes `text` into the row; name, kind, order and `builtin` stay. */
  setText(id: PresetId, text: string): void;
  remove(id: PresetId): void;
  /**
   * Gives the saved texts `from` owns to `to`, after the target's own of each kind, in their order: a text whose `textKey` the
   * target's same kind already holds is dropped (it is the same text), the rest are re-pointed. All or none.
   */
  moveToProject(from: ProjectId, to: ProjectId): void;
  /** Stores this order for `kind`; `ids` is every preset of one `list` (a project's and the global ones, or the global ones), each once. */
  reorder(kind: PresetKind, ids: readonly PresetId[]): void;
}
