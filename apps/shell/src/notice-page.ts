/**
 * The pages that say why the studio did not start or could not be stopped, one per {@link StartProblem}, in the
 * shell's one look (`shell-page.ts`). The page is what the user reads, so its text comes from the translation tree and is
 * plain: no terminal command, no log file name, no process number. Every value that comes from outside (a program's name, a log
 * line, a message) goes through `escapeHtml`. The buttons are the door's to answer: `retry` starts again, `log` opens the
 * server's log, `restart-backend` stops the backend and starts it again, `quit` leaves where there is no tray yet.
 */
import { PRODUCT_NAME } from '@onart/contracts/light';

import { otherCopyName } from './other-copy.ts';
import { buttons, escapeHtml, serverLogTail, shellPage } from './shell-page.ts';
import { words } from './speech.ts';

import type { CloseRefusal, Leftover, ShellPage } from './ports.ts';
import type { PageButton } from './shell-page.ts';
import type { StartProblem } from './start-problem.ts';

/** What the page for a problem is made with. */
export interface ProblemPageOptions {
  /** True where the shell has no tray yet: the footer also has the quit button. */
  readonly quit?: boolean;
  /** True when the update kept the previous installer: the page of a failed first start offers «Повернути попередню версію». */
  readonly wayBack?: boolean;
}

/** The program that holds the port, as the page words it: its file name, without the folder. */
const holder = (problem: Extract<StartProblem, { kind: 'port-held' }>): string => {
  const exe = problem.exePath?.split(/[\\/]/).pop();
  return `<b>${escapeHtml(exe === undefined || exe === '' ? words().noticePage.unknownProgram : exe)}</b>`;
};

/** Why the other copy would not close, in words: what it is busy with is said as it reports it. `name` is already escaped. */
const refusalText = (refusal: CloseRefusal, name: string): string => {
  const text = words().noticePage;
  if (refusal.kind === 'anonymous') return text.otherCopyAnonymous(name);
  if (refusal.kind === 'unanswered') return text.otherCopyUnanswered(name);
  const holds = [...new Set(refusal.holds.map((hold) => text.otherCopyHolds[hold]))];
  return text.otherCopyBusy(name, holds.join(', '));
};

/** What a page says besides its footer. */
interface Wording {
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly log?: string;
}

/** One wording per problem kind. */
type Wordings = {
  readonly [K in StartProblem['kind']]: (
    problem: Extract<StartProblem, { kind: K }>,
    options: ProblemPageOptions,
  ) => Wording;
};

const wordings = (): Wordings => {
  const text = words().noticePage;
  return {
    'migration-failed': (problem, options) => ({
      heading: text.migrationFailedHeading,
      paragraphs: [
        text.migrationFailed(PRODUCT_NAME),
        options.wayBack === true ? text.migrationFailedWayBack : text.migrationFailedNoWayBack,
      ],
      log: problem.logTail,
    }),
    'port-held': (problem) => ({
      heading: text.portBusy(problem.port),
      paragraphs: [text.portHeldBy(PRODUCT_NAME, holder(problem)), text.closeThatProgram],
    }),
    'port-answers': (problem) => ({
      heading: text.portBusy(problem.port),
      paragraphs: [text.portAnswers(problem.port, PRODUCT_NAME, problem.status), text.closeIt],
    }),
    'database-newer': (problem) => ({
      heading: text.databaseNewerHeading,
      paragraphs: [text.databaseNewer(PRODUCT_NAME), text.databaseAdvice],
      log: problem.logTail,
    }),
    timeout: (problem) => ({
      heading: text.timeoutHeading(problem.seconds),
      paragraphs: [problem.stopped ? text.timeoutStopped : text.timeoutLeftRunning],
      log: problem.logTail,
    }),
    busy: (problem) => ({
      heading: text.busyHeading,
      paragraphs: [text.busyBody(PRODUCT_NAME), text.busyAdvice],
      log: problem.logTail,
    }),
    'other-copy': (problem) => {
      return {
        heading: text.otherCopyHeading(otherCopyName()),
        paragraphs: [
          ...(problem.refusal === undefined
            ? []
            : [refusalText(problem.refusal, escapeHtml(otherCopyName()))]),
          text.otherCopyAsk,
        ],
      };
    },
    'build-mismatch': (problem) => ({
      heading: text.buildMismatchHeading,
      paragraphs: [
        text.buildMismatch(escapeHtml(problem.server), escapeHtml(problem.shell)),
        text.buildMismatchAdvice,
      ],
    }),
    failed: (problem) => ({
      heading: text.failedHeading(PRODUCT_NAME),
      paragraphs: [escapeHtml(problem.message)],
      log: problem.logTail,
    }),
  };
};

/** The footer for a kind: a server of another build or one that does not answer is restarted, the rest start again. */
const footers = (): Readonly<Record<StartProblem['kind'], readonly PageButton[]>> => {
  const button = buttons();
  return {
    'port-held': [button.retry, button.log],
    'port-answers': [button.retry, button.log],
    'database-newer': [button.retry, button.log],
    'migration-failed': [button.retry, button.log],
    timeout: [button.retry, button.log],
    busy: [button.retry, button.restartBackend, button.log],
    'other-copy': [button.closeOther],
    'build-mismatch': [button.restartBackend, button.log],
    failed: [button.retry, button.log],
  };
};

/** The page that says why the studio did not start. */
export const problemPage = (problem: StartProblem, options: ProblemPageOptions = {}): ShellPage => {
  const wording = (
    wordings()[problem.kind] as (problem: StartProblem, options: ProblemPageOptions) => Wording
  )(problem, options);
  const way = options.wayBack === true && problem.kind === 'migration-failed';
  const footer = way
    ? [buttons().previousVersion, ...footers()[problem.kind]]
    : footers()[problem.kind];
  return shellPage({
    heading: wording.heading,
    paragraphs: wording.paragraphs,
    log: wording.log === undefined ? undefined : serverLogTail(wording.log),
    buttons: options.quit === true ? [...footer, buttons().quit] : footer,
  });
};

/** The page for a backend that did not stop when asked: it may still run. */
export const stopFailedPage = (): ShellPage =>
  shellPage({
    heading: words().noticePage.stopFailedHeading,
    paragraphs: [words().noticePage.stopFailed],
    buttons: [buttons().retry, buttons().log],
  });

/**
 * The page for a quit after which something of ours still runs: it names what, and offers to stop again or to leave it running
 * (which says what stays: it holds memory until it is stopped).
 */
export const leftoverPage = (left: readonly Leftover[]): ShellPage => {
  const text = words().noticePage;
  return shellPage({
    heading: text.leftoverHeading,
    paragraphs: [
      text.leftoverRunning([...new Set(left.map((one) => text.leftoverNames[one.kind]))]),
      text.leftoverIfLeft,
    ],
    buttons: [buttons().retryStop, buttons().quitAnyway],
  });
};

/** The page for a start that failed before the shell had a window of its own: the reason, and the way out. */
export const startFailurePage = (reason: string): ShellPage =>
  shellPage({
    heading: words().noticePage.startFailed(PRODUCT_NAME),
    paragraphs: [escapeHtml(reason)],
    buttons: [buttons().quit],
  });
