import { updateView } from '../../entities/update/index.ts';
import { f, w } from '../../shared/i18n/index.ts';
import { actLine } from './act-line.ts';

import type { ActLine } from './act-line.ts';
import type { NoticeRelease } from '../../entities/update/index.ts';
import type { UpdateStatus } from '@onart/contracts';

/** What the right page's foot holds: the offer, the running act, the failure or the end. */
export type BookFoot =
  /** A newer version stands and nothing runs: «Пізніше» and, on the PC, «Оновити» (`enabled` while no check is on its way). */
  | { readonly kind: 'offer'; readonly install: boolean; readonly enabled: boolean }
  /** The act runs: its step, bar and percent in the buttons' place, «Скасувати» while it may be ended (on the PC). */
  | { readonly kind: 'act'; readonly line: ActLine; readonly cancel: boolean }
  /** The act stopped before anything changed: the reason, and «Спробувати знову» on the PC. */
  | { readonly kind: 'failed'; readonly reason: string; readonly retry: boolean }
  /** The new version runs: «Готово». */
  | { readonly kind: 'done' };

/** The update window's right page: the title, the facts under it and the foot. */
export interface BookView {
  readonly title: string;
  readonly facts: readonly string[];
  readonly foot: BookFoot;
}

/**
 * The window as a pure view of the studio's `update.status` (one state, one foot), the release it tells of, the device (`onPc`: «Оновити»,
 * «Спробувати знову» and «Скасувати» are the PC's acts; another device sees the facts and the progress) and the frames the studio holds.
 */
export const bookView = (
  status: UpdateStatus,
  release: NoticeRelease,
  onPc: boolean,
  queued: number,
): BookView => {
  const words = w().web.widgets;
  const view = updateView(status);
  const { act } = status;
  const published =
    release.publishedAt === null
      ? []
      : [words.cUpdateModal.published(f().releaseDay(Date.parse(release.publishedAt)))];
  const facts = [words.cSettingsUpdate.version(release.version), ...published];
  const line = actLine(view, status.running, queued);

  if (act.state === 'updated' || act.state === 'engine') {
    // the new version runs; while its engine is built the foot says the step, then «Готово»
    const updatedTitle = words.cSettingsUpdate.act.updated(act.to);
    return {
      title: updatedTitle,
      facts,
      foot: line === null ? { kind: 'done' } : { kind: 'act', line, cancel: false },
    };
  }
  const title = words.cUpdateModal.title;
  if (act.state === 'failed') {
    const reason = words.cSettingsUpdate.act.failed(words.cSettingsUpdate.failures[act.reason]);
    return { title, facts, foot: { kind: 'failed', reason, retry: onPc && view.canApply } };
  }
  if (line !== null) {
    return { title, facts, foot: { kind: 'act', line, cancel: onPc && view.canCancel } };
  }
  return { title, facts, foot: { kind: 'offer', install: onPc, enabled: view.canApply } };
};
