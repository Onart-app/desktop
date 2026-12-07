import type { DeletionKind, FileRef } from '../domain/deletion.ts';
import type { HoldId } from '@onart/contracts';

/** A file a delete moved aside, with what the purge needs to clean after it. */
export interface HeldFile {
  /** The root it lay in. */
  readonly root: string;
  /** Its path under the root, `/` between segments. */
  readonly path: string;
  /** The name the lists showed. */
  readonly name: string;
  readonly bytes: number;
  readonly sha256?: string | undefined;
  readonly kind: DeletionKind;
  readonly refs?: readonly FileRef[] | undefined;
  /** A file he placed by hand: its hold ends at the Recycle Bin (it is moved home first), never in a delete for good unless `forGood`. */
  readonly his?: boolean | undefined;
  /** He confirmed «delete for good» for this file of his, which the bin could not hold: it is deleted at the window's end (only while the bin still cannot hold it), and a start moves it home like any file of his. */
  readonly forGood?: boolean | undefined;
}

/** A held file as the window's end names it: the root and the path under it. */
export type HeldPlace = Pick<HeldFile, 'root' | 'path'>;

/** What the drive's Recycle Bin says of a file: it can hold it (`ok`), the file is bigger than its capacity (`too-big`), or the bin is switched off for the drive (`off`). */
export type RecyclerVerdict = 'ok' | 'too-big' | 'off';

/**
 * The Windows Recycle Bin (infra). Only a file he placed by hand ends there; the studio never asks the bin to bring a file back (the
 * undo window is the holding folder's).
 */
export interface Recycler {
  /** Whether the bin of the drive of `path` can hold a file of `bytes`: a file it cannot hold would be deleted for good, so it is checked before anything moves. */
  check(path: string, bytes: number): Promise<RecyclerVerdict>;
  /**
   * Sends the file at `path` to the bin; it stays where it is when this throws.
   * @throws {AppError} `CONFLICT` `in-use` when the file is open elsewhere, `NOT_FOUND` when it is gone.
   */
  recycle(path: string): Promise<void>;
}

/** The files one delete moved aside, as the holding folder remembers them. */
export interface HoldRecord {
  readonly id: HoldId;
  /** When the hold was made, epoch ms. */
  readonly at: number;
  readonly files: readonly HeldFile[];
}

/**
 * The studio's holding folder (infra): `<root>\.onart-deleted\<holdId>\…` on the volume of each file, outside every model-type
 * folder, so a hold is a rename, costs no space and is undone byte for byte.
 */
export interface HoldingFolder {
  /**
   * Moves the files aside under a new hold id; all or none. The empty folders left above a moved file are removed, but never one in
   * `keep` (folders under a root, `/` between segments, that a queued download writes into) or above one.
   * @throws {AppError} `CONFLICT` `in-use` when a file is open elsewhere (nothing is left moved).
   */
  hold(files: readonly HeldFile[], keep?: readonly string[]): Promise<HoldRecord>;
  /**
   * Moves the files of a hold back to where they lay.
   * @throws {AppError} `NOT_FOUND` for an unknown or purged hold; `CONFLICT` `occupied` when a path is taken again (nothing is moved).
   */
  undo(id: HoldId): Promise<HeldFile[]>;
  /**
   * Ends the hold at the window's end: its files are deleted for good, except the files that are his: those are moved home (where the
   * place is free) and stay, never deleted, but for a file marked `forGood` that `deleting` names: only that one is deleted. Answers
   * the record of the files deleted for good, or `undefined` for an unknown (or stuck, see `purgeHolds`) hold or one that held only his.
   */
  purge(id: HoldId, deleting?: readonly HeldPlace[]): Promise<HoldRecord | undefined>;
  /**
   * Moves the files of the hold that are his home, where their place is free, and answers them (the window's end: the caller recycles
   * them); a `forGood` file that `deleting` names stays in the hold for the purge.
   */
  release(id: HoldId, deleting?: readonly HeldPlace[]): Promise<HeldFile[]>;
  /** The ids of the holds there are now, read at once (the studio's start takes them before it serves, so a later hold is not among them). */
  heldIds(): readonly HoldId[];
  /**
   * Ends the holds `ids` (the studio's start: a stop inside the window loses the undo) and answers what they deleted for good. A
   * hold a failed delete could not move home is not deleted: its files go back where their place is free and the rest stay held; a
   * file of his is moved home likewise, never deleted.
   */
  purgeHolds(ids: readonly HoldId[]): Promise<HoldRecord[]>;
}
