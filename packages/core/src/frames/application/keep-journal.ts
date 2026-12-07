import { FrameIdSchema } from '@onart/contracts';

import type { FrameId } from '@onart/contracts';
import type { StudioMeta } from '../../projects/index.ts';

/** The `studio_meta` key that holds the keeps in flight. */
const KEY = 'pending-keeps';

/**
 * A keep from the anonymous session in flight: where its plain picture and sidecar are being written in the target project, and
 * the proof that the picture is the keep's own (the hash of the bytes written). The session's own row cannot hold it: the session
 * is gone at the next start, so the record lives in the studio's database.
 */
export interface KeepMark {
  readonly frameId: FrameId;
  /** The target project's root, which the two paths must lie below before anything is removed. */
  readonly root: string;
  readonly image: string;
  readonly sidecar: string;
  /** The sha256 of the picture's bytes, as lowercase hex. */
  readonly sha256: string;
}

const FIELDS = ['frameId', 'root', 'image', 'sidecar', 'sha256'] as const;

/** Whether `value` is a whole {@link KeepMark}. */
const isKeepMark = (value: unknown): value is KeepMark =>
  typeof value === 'object' &&
  value !== null &&
  FIELDS.every((field) => typeof (value as Record<string, unknown>)[field] === 'string') &&
  FrameIdSchema.safeParse((value as Record<string, unknown>).frameId).success;

/**
 * The record of the keeps from the anonymous session in flight: written before the first file of a keep is written, cleared
 * once the row stands in the target project or the files are taken back. A crash in between leaves it, and the start-up
 * reconcile settles the keep (`makeReconcileMoves`).
 */
export interface KeepJournal {
  /** Records a keep before its files are written. */
  record(mark: KeepMark): void;
  /** Clears the record of the keep of a frame; no record changes nothing. */
  clear(frameId: FrameId): void;
  /** Every keep in flight, oldest first. */
  list(): KeepMark[];
}

/**
 * Builds the keep journal over the studio's key-value facts. The keeps run one at a time (the frame actions' lock), so the
 * list is one value rewritten whole. A value that cannot be read lists nothing: the reconcile then removes nothing, the safe side.
 */
export const makeKeepJournal = (
  meta: Pick<StudioMeta, 'read' | 'write' | 'remove'>,
): KeepJournal => {
  const list = (): KeepMark[] => {
    const text = meta.read(KEY);
    if (text === undefined) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(text);
      return Array.isArray(parsed) ? parsed.filter(isKeepMark) : [];
    } catch {
      return []; // unreadable: no keep is proven, so none of its files is touched
    }
  };
  const store = (marks: readonly KeepMark[]): void => {
    if (marks.length === 0) {
      meta.remove(KEY);
    } else {
      meta.write(KEY, JSON.stringify(marks));
    }
  };
  return {
    record: (mark) => {
      store([...list().filter((held) => held.frameId !== mark.frameId), mark]);
    },
    clear: (frameId) => {
      store(list().filter((held) => held.frameId !== frameId));
    },
    list,
  };
};
