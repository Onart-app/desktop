/**
 * `POST /viewport`: a content size, the phone layout, or a reset.
 * A size that fits the display resizes the window; a larger one (Windows clamps a window to its
 * monitor without a word) and the phone layout use `Emulation.setDeviceMetricsOverride`. While
 * emulating, `capturePage` ignores the override, so shots go through `Page.captureScreenshot`
 * (`isEmulated`). The state lives here so shot and metrics read the same facts.
 */
import { bodyObject, firstRefusal, numberIn, refused, unwrap } from '../params.ts';
import { settleWithin } from '../page-eval.ts';
import { fieldOf, listOf, numberOf, textOf } from '../values.ts';

import type { AgentPort } from '../../ports.ts';
import type { Parsed } from '../params.ts';
import type { CdpSession } from './session.ts';

/** The phone layout of the spec: 390 x 844 CSS pixels at 3x, mobile (turned on its side: 844 x 390). */
const PHONE = { width: 390, height: 844, deviceScaleFactor: 3 } as const;

/** How the viewport stands now. */
export interface ViewportState {
  /** `none`: the window as it is. `window`: resized. `emulated`: a device-metrics override is on. */
  kind: 'none' | 'window' | 'emulated';
  /** The size in CSS pixels the page sees; 0 while `none`. */
  width: number;
  height: number;
  /** The scale emulated (the window's own while `kind` is `window` or `none` is not tracked here). */
  deviceScaleFactor: number;
  phone: boolean;
  /** The content size before the first change, so a reset can put it back. */
  base: { readonly width: number; readonly height: number } | undefined;
  /** The id of the script that marks every new page as a phone's while the phone layout stands (see `markPhone`). */
  markScript: string | undefined;
}

/** A fresh state: nothing changed. */
export const createViewportState = (): ViewportState => ({
  kind: 'none',
  width: 0,
  height: 0,
  deviceScaleFactor: 1,
  phone: false,
  base: undefined,
  markScript: undefined,
});

/** One validated viewport request. */
export type ViewportRequest =
  | { readonly mode: 'size'; readonly width: number; readonly height: number }
  | { readonly mode: 'phone'; readonly landscape: boolean }
  | { readonly mode: 'reset' };

const parseSize = (source: Record<string, unknown>): Parsed<ViewportRequest> => {
  const width = numberIn(source, 'width', { min: 200, max: 7680, fallback: 0 });
  const height = numberIn(source, 'height', { min: 200, max: 4320, fallback: 0 });
  const problem = firstRefusal(width, height);
  if (problem) return problem;
  if (unwrap(width) === 0 || unwrap(height) === 0) {
    return { error: 'give width and height, or phone: true, or reset: true' };
  }
  return {
    value: { mode: 'size', width: Math.trunc(unwrap(width)), height: Math.trunc(unwrap(height)) },
  };
};

/** Validates a request body. */
export const parseViewport = (body: unknown): Parsed<ViewportRequest> => {
  const source = bodyObject(body);
  if (refused(source)) return source;
  if (source.value.reset === true) return { value: { mode: 'reset' } };
  if (source.value.phone === true) {
    return { value: { mode: 'phone', landscape: source.value.landscape === true } };
  }
  return parseSize(source.value);
};

/** Whether shots must go through `Page.captureScreenshot` because an override is on. */
export const isEmulated = (state: ViewportState): boolean => state.kind === 'emulated';

/** What emulating needs. */
export interface EmulationTools {
  readonly cdp: CdpSession;
  readonly window: AgentPort;
  readonly state: ViewportState;
}

/**
 * The attribute on `<html>` that tells the SPA it is looked at as a phone, so the shell's window buttons (which a real
 * phone never has) draw nowhere and do not widen the layout: `c-window-controls` hides itself on it.
 */
const PHONE_ATTRIBUTE = 'data-onart-phone';
// A script added for every new document runs before `<html>` exists (`document.documentElement` is null then and a plain
// `setAttribute` throws, so a reload lost the mark): it waits for the root to appear.
const SET_MARK = `(() => {
  const mark = () => {
    const root = document.documentElement;
    if (root === null) return false;
    root.setAttribute('${PHONE_ATTRIBUTE}', '1');
    return true;
  };
  if (mark()) return;
  const watch = new MutationObserver(() => {
    if (mark()) watch.disconnect();
  });
  watch.observe(document, { childList: true });
})()`;
const DROP_MARK = `document.documentElement.removeAttribute('${PHONE_ATTRIBUTE}')`;

/** Puts the mark on the page now and on every page it loads while the phone layout stands (a reload keeps it). */
const markPhone = async (tools: EmulationTools): Promise<void> => {
  const added = await tools.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: SET_MARK });
  const id = textOf(fieldOf(added, 'identifier'));
  tools.state.markScript = id === '' ? undefined : id;
  await tools.cdp.send('Runtime.evaluate', { expression: SET_MARK });
};

/** Takes the mark off the page and stops putting it on the next ones. */
const unmarkPhone = async (tools: EmulationTools): Promise<void> => {
  const { markScript } = tools.state;
  if (markScript === undefined) return;
  tools.state.markScript = undefined;
  await tools.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: markScript });
  await tools.cdp.send('Runtime.evaluate', { expression: DROP_MARK });
};

const clearEmulation = async (tools: EmulationTools): Promise<void> => {
  if (tools.state.kind !== 'emulated') return;
  await tools.cdp.send('Emulation.clearDeviceMetricsOverride');
  await tools.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await unmarkPhone(tools);
};

interface Emulation {
  readonly width: number;
  readonly height: number;
  readonly deviceScaleFactor: number;
  readonly phone: boolean;
}

const emulate = async (tools: EmulationTools, spec: Emulation): Promise<void> => {
  const { width, height, deviceScaleFactor, phone } = spec;
  await tools.cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor,
    mobile: phone,
  });
  await tools.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: 5 });
  Object.assign(tools.state, { kind: 'emulated', width, height, deviceScaleFactor, phone });
};

const fitsDisplay = (tools: EmulationTools, width: number, height: number): boolean => {
  const { display } = tools.window.state();
  return width <= display.width && height <= display.height;
};

const restoreWindowSize = ({ state, window }: EmulationTools): void => {
  const base = state.base ?? window.state().contentSize;
  // the window may have been resized before an emulation took over (`kind` is no witness of that): ask the window itself
  const now = window.state().contentSize;
  if (now.width !== base.width || now.height !== base.height) {
    window.setContentSize(base.width, base.height);
  }
};

const reset = async (tools: EmulationTools): Promise<void> => {
  const { state } = tools;
  await clearEmulation(tools);
  restoreWindowSize(tools);
  Object.assign(state, createViewportState());
};

const phone = async (
  tools: EmulationTools,
  request: Extract<ViewportRequest, { mode: 'phone' }>,
): Promise<void> => {
  await clearEmulation(tools);
  const { width, height } = PHONE;
  await emulate(tools, {
    ...PHONE,
    ...(request.landscape ? { width: height, height: width } : {}),
    phone: true,
  });
  await markPhone(tools);
};

const resize = async (
  tools: EmulationTools,
  request: Extract<ViewportRequest, { mode: 'size' }>,
): Promise<void> => {
  const { width, height } = request;
  await clearEmulation(tools);
  if (!fitsDisplay(tools, width, height)) {
    const deviceScaleFactor = tools.window.state().scaleFactor;
    await emulate(tools, { width, height, deviceScaleFactor, phone: false });
    return;
  }
  tools.window.setContentSize(width, height);
  await settleToPage(tools.window, width, height);
  Object.assign(tools.state, { kind: 'window', width, height, phone: false });
};

/** How long the page gets to answer the measure (a page in a navigation never does). */
const MEASURE_TIMEOUT_MS = 2_000;
/**
 * The page's own width and height in CSS pixels and its pixel ratio (the display's scale times the zoom), read after
 * the next frame so the resize has reached the page; a hidden window paints no frame, so the wait ends at 100 ms.
 */
const PAGE_SIZE = `new Promise((resolve) => {
  const read = () => resolve([window.innerWidth, window.innerHeight, window.devicePixelRatio]);
  setTimeout(read, 100);
  requestAnimationFrame(read);
})`;

/**
 * How many window units the page is wider and taller than asked: its CSS size times the zoom (pixel ratio over the
 * display's scale) less the size asked.
 */
const excessOf = (seen: unknown, scale: number, asked: { width: number; height: number }) => {
  const [width, height, ratio] = listOf(seen);
  const zoom = numberOf(ratio, scale) / scale;
  return {
    width: Math.round(numberOf(width, asked.width) * zoom) - asked.width,
    height: Math.round(numberOf(height, asked.height) * zoom) - asked.height,
  };
};

/**
 * A frameless window on Windows can come out larger than the content size it was given (an invisible resize border:
 * 1000 asked, 1016 seen by the page). Reads the page's size once and, when it is off, asks the window for the
 * difference less. A page that does not answer is left as it is.
 */
const settleToPage = async (window: AgentPort, width: number, height: number): Promise<void> => {
  try {
    const measured = await settleWithin(window.executeJavaScript(PAGE_SIZE), MEASURE_TIMEOUT_MS);
    if (measured.timedOut) return;
    const excess = excessOf(measured.value, window.state().scaleFactor, { width, height });
    if (excess.width === 0 && excess.height === 0) return;
    window.setContentSize(width - excess.width, height - excess.height);
  } catch {
    // no page to measure (loading, crashed): the window keeps the size it was given
  }
};

/**
 * Emulates `size` from the start, whatever the display says: the shell clamped the window to its display
 * and the instance was asked for more. Afterwards shots use
 * `Page.captureScreenshot` like after a `POST /viewport` that did not fit.
 */
export const emulateAtStart = async (
  tools: EmulationTools,
  size: { readonly width: number; readonly height: number },
): Promise<void> => {
  const { window, state } = tools;
  state.base ??= window.state().contentSize;
  await emulate(tools, { ...size, deviceScaleFactor: window.state().scaleFactor, phone: false });
};

/**
 * The debugger went away, and with it every override and every script it had added: forgets the viewport state, and
 * takes the phone mark off the page when the phone layout stood, so a PC-sized page does not stay marked until a
 * reload. The page call attaches the debugger again; a page that does not answer keeps the mark until its reload.
 */
export const forgetViewport = (cdp: CdpSession, state: ViewportState): void => {
  const wasPhone = state.phone;
  Object.assign(state, createViewportState());
  if (!wasPhone) return;
  cdp.send('Runtime.evaluate', { expression: DROP_MARK }).catch(() => {
    // the page is gone or the server is stopping: a reload drops the mark with the page
  });
};

/** Applies a request and answers the state it left. */
export const applyViewport = async (
  tools: EmulationTools,
  request: ViewportRequest,
): Promise<ViewportState> => {
  tools.state.base ??= tools.window.state().contentSize;
  if (request.mode === 'reset') await reset(tools);
  else if (request.mode === 'phone') await phone(tools, request);
  else await resize(tools, request);
  return tools.state;
};
