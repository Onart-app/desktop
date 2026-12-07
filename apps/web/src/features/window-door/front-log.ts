import { UI_LOG_BATCH_MS, UI_LOG_LINE_MAX, UI_LOG_LINES_PER_MINUTE } from '@onart/contracts';

import type { UiLogLine } from '@onart/contracts';

/** What the front's log needs of the page. */
export interface FrontLogPorts {
  /** Sends a batch (`ui.log`). A failure is dropped: a log must never raise one. */
  send: (lines: UiLogLine[]) => Promise<unknown>;
  /** The anonymous session is on screen: nothing is kept of what the window says then. */
  busy: () => boolean;
  /** The page cannot yet tell what is on screen (a reload, its lists on their way): what it said waits for the answer. */
  unsure: () => boolean;
  /** The time now (ms). */
  now?: () => number;
}

/** One argument of a console call as text. */
function textOf(value: unknown): string {
  if (value instanceof Error) {
    return value.stack ?? value.message;
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value !== 'object' || value === null) {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    // a cyclic object or a getter that throws: the line still says that something was logged
    return Object.prototype.toString.call(value);
  }
}

/** The text of a console call. */
const consoleText = (args: readonly unknown[]): string =>
  args.map(textOf).join(' ').slice(0, UI_LOG_LINE_MAX);

/**
 * Sends the front's own errors to the studio: `console.error`, `console.warn`, `window.onerror` and unhandled promise
 * rejections, batched every {@link UI_LOG_BATCH_MS} and capped at {@link UI_LOG_LINES_PER_MINUTE} lines a minute (the rest are
 * dropped). While the anonymous session is on screen nothing is kept. Returns the function that puts the console back.
 */
export function startFrontLog(ports: FrontLogPorts): () => void {
  const now = ports.now ?? (() => Date.now());
  const pending: UiLogLine[] = [];
  let windowStart = now();
  let sentInWindow = 0;

  const add = (line: UiLogLine): void => {
    if (ports.busy()) {
      return;
    }
    if (now() - windowStart >= 60_000) {
      windowStart = now();
      sentInWindow = 0;
    }
    if (sentInWindow + pending.length >= UI_LOG_LINES_PER_MINUTE) {
      return;
    }
    pending.push({ ...line, text: line.text.slice(0, UI_LOG_LINE_MAX) });
  };

  const flush = (): void => {
    if (ports.unsure()) {
      return; // a reload in the session reads as nothing on screen: its first lines are judged once the lists came
    }
    const batch = pending.splice(0);
    if (batch.length === 0 || ports.busy()) {
      return;
    }
    sentInWindow += batch.length;
    // a log must never raise one: a batch that cannot be sent is dropped
    void ports.send(batch).catch(() => undefined);
  };

  const original = { error: console.error, warn: console.warn };
  for (const level of ['error', 'warn'] as const) {
    console[level] = (...args: unknown[]): void => {
      original[level].apply(console, args);
      add({ level, source: 'console', text: consoleText(args) });
    };
  }
  const onError = (event: ErrorEvent): void => {
    add({
      level: 'error',
      source: 'onerror',
      text: consoleText([event.error ?? event.message]),
    });
  };
  const onRejection = (event: PromiseRejectionEvent): void => {
    add({ level: 'error', source: 'rejection', text: consoleText([event.reason]) });
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  const timer = setInterval(flush, UI_LOG_BATCH_MS);

  return () => {
    clearInterval(timer);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    console.error = original.error;
    console.warn = original.warn;
  };
}
