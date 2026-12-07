/**
 * The pages the studio window shows when the backend died and the shell could not bring it back, or when it is alive and does not
 * answer. The crash page says why, from the end of the server's console log, and offers «Спробувати знову» and
 * «Відкрити журнал»; the hang page says the backend does not answer and offers «Перезапустити бекенд» and «Відкрити журнал». Both
 * are built in the shell's one look (`shell-page.ts`): their buttons are links the window's owner hears.
 */
import { buttons, serverLogTail, shellPage } from './shell-page.ts';
import { words } from './speech.ts';

import type { ShellPage } from './ports.ts';

/** How many lines of the log the page shows at most. */
const REASON_LINES = 8;

/** A line that names the failure itself (an error, an exception, a Windows error code). */
const FAILURE_LINE = /error|exception|fatal|reject|crash|\bE[A-Z]{3,}\b/i;

/**
 * The few lines that say why the server died, from the end of its console log (`tail`): from the last line that names a failure
 * (one line before it for context) to the end, at most {@link REASON_LINES}; else the last five lines. Empty when the log is empty.
 */
export const crashReason = (tail: string): string => {
  const lines = tail
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '');
  const failure = lines.findLastIndex((line) => FAILURE_LINE.test(line));
  const from = failure < 0 ? Math.max(0, lines.length - 5) : Math.max(0, failure - 1);
  return lines.slice(from, from + REASON_LINES).join('\n');
};

/** The page for a backend that stopped and did not come back; `reason` is {@link crashReason} of the log. */
export const crashPage = (reason: string): ShellPage =>
  shellPage({
    heading: words().crashPage.stopped,
    paragraphs: reason === '' ? [words().crashPage.noReason] : [],
    log: serverLogTail(reason),
    buttons: [buttons().retry, buttons().log],
  });

/** The page for a backend that lives and does not answer: nothing is stopped until the button is pressed. */
export const hangPage = (): ShellPage =>
  shellPage({
    heading: words().crashPage.hangHeading,
    paragraphs: [words().crashPage.hangAlive, words().crashPage.hangRestart],
    buttons: [buttons().restartBackend, buttons().log],
  });

/** The page for a studio page whose renderer died twice in a row while the backend lives: reloading it again would only loop. */
export const rendererGonePage = (): ShellPage =>
  shellPage({
    heading: words().crashPage.rendererGoneHeading,
    paragraphs: [words().crashPage.rendererGone],
    buttons: [buttons().retry, buttons().quit],
  });
