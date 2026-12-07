/**
 * `GET /shot`: a PNG of the window, of a selector's box
 * or of a clip. A capture that lies is worse than none, so a minimized window is shown inactive,
 * invalidated and given a frame first, then minimized again only if nobody else touched it; a
 * window hidden to the tray answers 409 and is never shown; an empty surface gets one retry and
 * then 503. While the viewport is emulated `capturePage` would ignore the override, so the shot
 * goes through `Page.captureScreenshot`.
 * Live: an off-screen window painted in software is captured at once (about 0.1 s), and a
 * minimized one is shown inactive past the screen, captured and minimized again with no flash.
 */
import { boxOfSelector } from './cdp/dom.ts';
import { isEmulated } from './cdp/viewport.ts';
import { settleWithin } from './page-eval.ts';
import { queryOneOf, refused } from './params.ts';
import { badRequest, cdpFail, fail, png } from './respond.ts';
import { fieldOf } from './values.ts';

import type { AgentRect, AgentWindowState } from '../ports.ts';
import type { Parsed } from './params.ts';
import type { AgentRuntime, Handler } from './runtime.ts';
import type { AgentResponse } from './types.ts';

/**
 * The most a shot waits for the page to paint what an act left pending (two frames and the idle after them), before it
 * captures anyway and says so in its answer. A heavy canvas redraw takes a few hundred milliseconds; a quiet page is done
 * in about two frames, so the bound is paid only by a page that cannot paint.
 */
export const PAINT_WAIT_MS = 1000;

/** How long the page's idle wait may take inside the paint wait: an idle that never comes ends the wait itself. */
const IDLE_WAIT_MS = 100;

/** Two animation frames (the second one's paint is flushed by then), then the page's idle: no work is left behind the picture. */
const PAINT_SETTLED = `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestIdleCallback(() => done(true), { timeout: ${String(IDLE_WAIT_MS)} }))))`;

/** The header that says the page had not finished painting when the shot was taken. */
export const PAINT_LATE_HEADER = 'x-paint-late';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47] as const;

const hasPngHeader = (bytes: Uint8Array): boolean =>
  bytes.length >= 24 && PNG_SIGNATURE.every((byte, at) => bytes[at] === byte);

/** The PNG signature, then the IHDR chunk's width and height (big-endian 32-bit at offsets 16 and 20). */
export const pngSize = (
  bytes: Uint8Array,
): { readonly width: number; readonly height: number } | undefined => {
  if (!hasPngHeader(bytes)) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
};

const isFourNumbers = (parts: number[]): parts is [number, number, number, number] =>
  parts.length === 4 && parts.every((part) => Number.isFinite(part));

/** A clip from `x,y,width,height`; undefined when the text is not four numbers with a positive size. */
export const parseClip = (raw: string): AgentRect | undefined => {
  const parts = raw.split(',').map((part) => Number(part.trim()));
  if (!isFourNumbers(parts)) return undefined;
  const [x, y, width, height] = parts;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
};

/** What `GET /shot` takes: an optional clip and an optional selector (`''` for none). */
interface ShotQuery {
  readonly clip: AgentRect | undefined;
  readonly selector: string;
}

const clipOf = (query: URLSearchParams): Parsed<AgentRect | undefined> => {
  const raw = query.get('clip');
  if (raw === null) return { value: undefined };
  const clip = parseClip(raw);
  return clip === undefined ? { error: 'clip must be x,y,width,height' } : { value: clip };
};

const parseShotQuery = (query: URLSearchParams): Parsed<ShotQuery> => {
  const format = queryOneOf(query, 'format', ['png'], 'png');
  if (refused(format)) return format;
  const clip = clipOf(query);
  if (refused(clip)) return clip;
  return { value: { clip: clip.value, selector: query.get('selector') ?? '' } };
};

/** Whether the page painted its pending work within {@link PAINT_WAIT_MS}; a page that answers an error counts as not painted. */
const waitForPaint = async (rt: AgentRuntime): Promise<boolean> => {
  const settled = await settleWithin(
    rt.window.executeJavaScript(PAINT_SETTLED),
    PAINT_WAIT_MS,
  ).catch(() => ({ timedOut: true }));
  return !settled.timedOut;
};

/** A capture, and whether the page had painted what it had pending when it was taken. */
interface Captured {
  readonly bytes: Uint8Array;
  readonly late: boolean;
}

const grabEmulated = async (rt: AgentRuntime, clip: AgentRect | undefined): Promise<Uint8Array> => {
  const answer = await rt.cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    ...(clip === undefined ? {} : { clip: { ...clip, scale: 1 } }),
  });
  const data = fieldOf(answer, 'data');
  return typeof data === 'string' ? Buffer.from(data, 'base64') : new Uint8Array();
};

const grab = (rt: AgentRuntime, clip: AgentRect | undefined): Promise<Uint8Array> =>
  isEmulated(rt.viewport)
    ? grabEmulated(rt, clip)
    : rt.window.capturePage(clip).catch(() => new Uint8Array());

const captureOnce = async (
  rt: AgentRuntime,
  clip: AgentRect | undefined,
  late: boolean,
): Promise<Captured> => {
  const first = await grab(rt, clip);
  if (first.length > 0) return { bytes: first, late };
  // One retry after a new frame was asked for.
  rt.window.invalidate();
  const painted = await waitForPaint(rt);
  return { bytes: await grab(rt, clip), late: late || !painted };
};

const sameSpot = (a: AgentRect, b: AgentRect): boolean => a.x === b.x && a.y === b.y;

/**
 * Puts a minimized window back only when it is still as we left it: shown, without the focus and
 * where we showed it. If the user restored it mid-shot it has the focus (or other bounds), and we
 * leave it alone.
 */
const minimizeAgain = (rt: AgentRuntime, shown: AgentRect): void => {
  const now = rt.window.state();
  if (now.mode === 'visible' && !now.focused && sameSpot(now.bounds, shown)) rt.window.minimize();
};

/**
 * Captures after the page painted what an act left pending (the act's frames come after the answer that ended it), showing
 * a minimized window inactive for the time it takes and putting it back after.
 */
const captureWindow = async (
  rt: AgentRuntime,
  minimized: boolean,
  clip: AgentRect | undefined,
): Promise<Captured> => {
  let shown: AgentRect | undefined;
  if (minimized) {
    rt.window.showInactive();
    rt.window.invalidate();
    shown = rt.window.state().bounds;
  }
  try {
    return await captureOnce(rt, clip, !(await waitForPaint(rt)));
  } finally {
    if (shown !== undefined) minimizeAgain(rt, shown);
  }
};

/** The PNG answer with its CSS size and scale, or 503 when the bytes are no picture. */
const pngAnswer = (rt: AgentRuntime, taken: Captured, windowScale: number): AgentResponse => {
  const size = pngSize(taken.bytes);
  if (size === undefined) {
    return fail(503, 'surface-unavailable', 'the window gave no picture (minimized or covered?)');
  }
  const scale = isEmulated(rt.viewport) ? rt.viewport.deviceScaleFactor : windowScale;
  return png(taken.bytes, {
    'x-css-width': String(Math.round((size.width / scale) * 100) / 100),
    'x-css-height': String(Math.round((size.height / scale) * 100) / 100),
    'x-scale': String(scale),
    ...(taken.late ? { [PAINT_LATE_HEADER]: '1' } : {}),
  });
};

/** The clip to shoot: the selector's border box (not scrolled to), else the given clip. */
const clipFor = async (
  rt: AgentRuntime,
  query: ShotQuery,
): Promise<Parsed<AgentRect | undefined>> => {
  if (query.selector === '') return { value: query.clip };
  const box = await boxOfSelector(rt.cdp, query.selector, false);
  return box === undefined
    ? { error: `nothing with a box matches ${query.selector}` }
    : { value: box };
};

const shootWindow = async (
  rt: AgentRuntime,
  state: AgentWindowState,
  query: ShotQuery,
): Promise<AgentResponse> => {
  const clip = await clipFor(rt, query);
  if (refused(clip)) return fail(404, 'not-found', clip.error);
  const taken = await captureWindow(rt, state.mode === 'minimized', clip.value);
  return pngAnswer(rt, taken, state.scaleFactor);
};

/** `GET /shot?selector=&clip=&format=png`. */
export const shot: Handler = async (req, { rt }) => {
  const query = parseShotQuery(req.query);
  if (refused(query)) return badRequest(query.error);
  const state = rt.window.state();
  if (state.mode === 'hidden') {
    return fail(409, 'hidden', 'the window is hidden to the tray; a shot never shows it');
  }
  try {
    return await shootWindow(rt, state, query.value);
  } catch (error) {
    return cdpFail(error);
  }
};
