import { w } from '../../shared/i18n/index.ts';
import { jobFailedWord } from '../../entities/frame/index.ts';
import { clockText, dayClockText } from '../../shared/lib/index.ts';

import type { Side } from '@onart/contracts';
import type { Notification } from '../../shared/lib/index.ts';
import type { HistoryRowView } from './history-labels.ts';

/**
 * The words of the notifications list: the head (also the icon's tooltip), the empty line, the clear-all button, the row's × and the
 * mark of a failure (the word of the queue's and the downloads' failed rows, too).
 */
export const NOTIFICATIONS_WORDS = {
  get title() {
    return w().web.widgets.cTopBar.notifications.title;
  },
  get empty() {
    return w().web.widgets.cTopBar.notifications.empty;
  },
  get clear() {
    return w().common.clear;
  },
  get remove() {
    return w().web.shared.ui.remove;
  },
  get failed() {
    return jobFailedWord();
  },
} as const;

/** What the popover draws: the empty line or the rows, newest first. */
export interface NotificationsView {
  empty: boolean;
  rows: HistoryRowView[];
}

/**
 * The list as the popover draws it, in the action history's row look: what happened, «×3» when it came three times in a row, its
 * clock, and a × that removes the row and nothing else. A failed row leads with the alert icon in the danger tone and its hover says
 * «Не вдалося»; its words stay in the primary tone, since an error is what he must see first. `rows` is the store's, oldest first; the view is newest first.
 */
export function notificationsView(rows: readonly Notification[]): NotificationsView {
  return {
    empty: rows.length === 0,
    rows: rows
      .map((row): HistoryRowView => {
        const failed = row.tone === 'failed';
        return {
          key: row.id,
          text: row.text,
          time: clockText(row.at),
          count: row.count,
          undone: false,
          dead: false,
          boundary: false,
          wrap: true,
          ...(failed ? { lead: { icon: 'alert', danger: true } } : {}),
          button: {
            target: null,
            icon: 'close',
            label: NOTIFICATIONS_WORDS.remove,
            kbd: undefined,
          },
          tip: failed ? [[row.text], [NOTIFICATIONS_WORDS.failed], [dayClockText(row.at)]] : [],
          tipText: '',
          reason: '',
        };
      })
      .reverse(),
  };
}

/**
 * What the shown side says of the other side's notifications: its name and how many it holds, never what they say; none when it
 * holds none. `side` is the other side.
 */
export function otherNotesLine(count: number, side: Side): string | null {
  return count === 0 ? null : `${w().common.sideNames[side]} · ${String(count)}`;
}
