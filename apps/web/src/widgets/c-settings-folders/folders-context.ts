import type { FolderKey } from './folders-view.ts';
import type { AnyMoveStatus } from '../../entities/gallery-move/index.ts';
import type { ComputedRef, Ref } from 'vue';

/**
 * A folder commit that waits for the user: which folder, where to, and, for the gallery, how many projects a move would take along
 * (`null` for the others, whose weight is read from the studio).
 */
export interface Choice {
  key: FolderKey;
  to: string;
  projects: number | null;
}

/** What the composables of the «Теки» section share: the drafts, the refusals under the rows, the pending choice and the facts read from the studio. */
export interface FoldersContext {
  /** The text of each field. */
  drafts: Record<FolderKey, string>;
  /** The line under each row from a refused call. */
  refusals: Record<FolderKey, string | null>;
  /** The choice waiting for the user (one at a time, on the row it names). */
  choice: Ref<Choice | null>;
  /** The folder as configured (`''` when unset). */
  configured: (key: FolderKey) => string;
  /** The folder in force, with no separator at its end (`''` while unknown). */
  inForce: (key: FolderKey) => string;
  /**
   * Where the models folder and the engines' root stand when the Onart folder is `to`, each in the place it has below the one in
   * force; undefined while they lie in no common folder.
   */
  placeRoot: (to: string) => { models: string; engine: string } | undefined;
  /** The state of the move of a folder (`idle` when it is another folder's). */
  moveOf: (key: FolderKey) => AnyMoveStatus;
  /** A folder's move is copying or switching. */
  movingOf: (key: FolderKey) => boolean;
  /** The queue has jobs running or waiting. */
  busy: ComputedRef<boolean>;
  /** The section's element, to move focus inside it. */
  root: () => HTMLElement | null;
}
