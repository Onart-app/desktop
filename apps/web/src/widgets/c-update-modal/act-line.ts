// What the window's foot says while the act runs: one true step of `update.status`'s act, its bar and its percent.
import { holdsOf } from '../../entities/update/index.ts';
import { f, w } from '../../shared/i18n/index.ts';

import type { UpdateView } from '../../entities/update/index.ts';

/** The step's line, the bar's value (0..1, null while the step does not say how far) and the percent shown at the line's end. */
export interface ActLine {
  readonly text: string;
  readonly value: number | null;
  readonly percent: string | null;
}

/** A step that does not say how far it is: its line alone, the bar travelling. */
const plain = (text: string): ActLine => ({ text, value: null, percent: null });

/**
 * The foot's line for a running act, or null when none runs (idle, failed, updated). `running` is the version that runs now (the kept
 * installer's), `queued` how many frames the studio holds while the act waits.
 */
export const actLine = (view: UpdateView, running: string, queued: number): ActLine | null => {
  const words = w().web.widgets.cUpdateModal.act;
  const { act, percent } = view;
  const fetched = {
    value: percent === null ? null : percent / 100,
    percent: percent === null ? null : f().percent(percent),
  };
  switch (act.state) {
    case 'waiting':
      return plain(
        act.holds.length === 0 ? words.preparing : words.waiting(holdsOf(act.holds, queued)),
      );
    case 'downloading':
      return { text: words.downloading, ...fetched };
    case 'verifying':
      return plain(words.verifying);
    case 'keeping':
      return { text: words.keeping(running), ...fetched };
    case 'copying':
      return plain(words.copying);
    case 'stopping':
      return plain(words.stopping);
    case 'engine':
      return plain(words.engine(act.index, act.total));
    default:
      return null;
  }
};
