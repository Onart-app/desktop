import { base } from './api-base.ts';
import {
  UiCommandInputSchema,
  UiLogInputSchema,
  UiLogResultSchema,
  UiReplyInputSchema,
  UiReplyResultSchema,
  UiResultSchema,
} from './ui.ts';

/**
 * The `ui` group of the API: an agent acts in the open window of the PC. `command` publishes the event `ui.command`; the window
 * answers with `reply`; the front's errors reach `logs/web.log` by `log`. All three are PC-only: another device's window never
 * acts, and a phone has no business with the PC's window.
 */
export const uiProcedures = {
  /**
   * Asks the open window to do `command` and waits for its answer: `{ done, reason?, result? }`. With no window answering in
   * 3 s it answers `{ done: false, reason: 'no-window' }`; while the anonymous session is on screen the window answers
   * `busy` and nothing else.
   */
  command: base.input(UiCommandInputSchema).output(UiResultSchema),
  /** A window's answer to the command named by `id`. The first answer wins; it says whether anyone still waited. */
  reply: base.input(UiReplyInputSchema).output(UiReplyResultSchema),
  /** A batch of the front's own errors and warnings; the studio appends them to `logs/web.log` (rotated at 1 MB, one old copy). */
  log: base.input(UiLogInputSchema).output(UiLogResultSchema),
};
