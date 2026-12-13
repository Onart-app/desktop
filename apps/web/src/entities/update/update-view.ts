import { percentOfBytes } from '../../shared/lib/index.ts';

import type { UpdateAct, UpdateProblem, UpdateRelease, UpdateStatus } from '@onart/contracts';

/** What the «Оновлення» row says: one state at a time. */
export type UpdateKind = 'unchecked' | 'current' | 'available' | UpdateProblem;

/** The states of the act in which it is at work and may be ended: it has not yet stopped the studio. */
const ENDABLE: ReadonlySet<UpdateAct['state']> = new Set([
  'waiting',
  'downloading',
  'verifying',
  'keeping',
  'copying',
]);

/** The row's state as a pure function of the studio's `update.status`. */
export interface UpdateView {
  /** What the last check left: the problem when there is one, else a newer version, else up to date (or never checked). */
  readonly kind: UpdateKind;
  /** A check is on its way. */
  readonly checking: boolean;
  /** The newer release (kept while the studio is offline), whose notes the row shows. */
  readonly available: UpdateRelease | null;
  /** The time of the last good check, in ms, or null before the first. */
  readonly checkedAt: number | null;
  /** Where the installing act stands. */
  readonly act: UpdateAct;
  /** An update is under way (the act waits, fetches, verifies, copies or has stopped the studio): nothing may start or check another. */
  readonly installing: boolean;
  /** «Оновити» may be pressed: a newer version stands, no check is on its way and no act is at work. */
  readonly canApply: boolean;
  /** «Скасувати» may be pressed: the act waits, downloads, verifies or copies (it has not stopped the studio). */
  readonly canCancel: boolean;
  /** The installer's fetch in whole percent (the new version's, or the running one's kept as the way back), or null while the act fetches none. */
  readonly percent: number | null;
}

/** What a check that read an answer, and one that never ran, leave when no problem stands. */
const calmKind = (status: UpdateStatus): UpdateKind => {
  if (status.available !== null) {
    return 'available';
  }
  return status.checkedAt === null ? 'unchecked' : 'current';
};

/** The fetch's progress in whole percent (0 while the size is not known): the new installer's or the kept one's; null for any other state. */
const percentOf = (act: UpdateAct): number | null => {
  if (act.state !== 'downloading' && act.state !== 'keeping') {
    return null;
  }
  return percentOfBytes(act.received, act.total);
};

/**
 * The row's state: a problem names itself (an offline one keeps the last good time and the newer version it knew, so the row says «could
 * not check» and never a fault), a newer release comes next, a check that read an answer is «latest». No toast stands behind any of them.
 * The act is read beside it: «Оновити» is open only while a newer version stands and the act is not at work.
 */
export const updateView = (status: UpdateStatus): UpdateView => {
  const kind = status.problem ?? calmKind(status);
  const { act } = status;
  const working = ENDABLE.has(act.state) || act.state === 'stopping' || act.state === 'engine';
  return {
    kind,
    checking: status.checking,
    available: status.available,
    checkedAt: status.checkedAt === null ? null : Date.parse(status.checkedAt),
    act,
    installing: working,
    canApply: status.available !== null && !status.checking && !working,
    canCancel: ENDABLE.has(act.state),
    percent: percentOf(act),
  };
};

/** Whether an update is under way: the one flag every entry to the update (the top bar's button, the row's «Перевірити» and «Оновити») reads. */
export const isInstalling = (status: UpdateStatus | undefined): boolean =>
  status !== undefined && updateView(status).installing;

/** Whether the settings carry the quiet dot: a newer version stands. */
export const hasNewerVersion = (status: UpdateStatus | undefined): boolean =>
  (status?.available ?? null) !== null;
