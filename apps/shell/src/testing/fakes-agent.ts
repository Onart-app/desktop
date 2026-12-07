/**
 * Fakes for the agent API's two ports: a window that records what the API did to it and
 * lets a test fire page events, and a DevTools door that answers protocol calls from a table.
 * Only test files import this file.
 */
import type {
  AgentActivity,
  AgentDisplays,
  AgentPageEvent,
  AgentPort,
  AgentRect,
  AgentWindowState,
  DebuggerPort,
} from '../ports.ts';

/** A PNG header with the given size: signature and IHDR, which is all `pngSize` reads. */
export const fakePng = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
};

/** The one display of the fake machine: 1920 x 1080 at the origin. */
const DISPLAY = { x: 0, y: 0, width: 1920, height: 1080 } as const;

/** The state of a visible 1440 x 900 window on a 1920 x 1080 display at scale 1. */
export const visibleWindowState = (): AgentWindowState => ({
  mode: 'visible',
  focused: false,
  bounds: { x: 100, y: 100, width: 1440, height: 900 },
  contentSize: { width: 1440, height: 860 },
  scaleFactor: 1,
  display: { width: 1920, height: 1080 },
});

/** A window that records its calls; a test sets `current`, `scripts` and `captures`, and fires events. */
export interface FakeAgentWindow extends AgentPort {
  /** What `state()` answers; assign a new object to move the window. */
  current: AgentWindowState;
  /** Every call that changes the window, in order (`showInactive`, `minimize`, `invalidate`, `reload`, ...). */
  readonly calls: string[];
  /** The scripts `executeJavaScript` was given. */
  readonly scripts: string[];
  /** The rectangles `capturePage` was asked for (undefined = the whole window). */
  readonly captureRects: (AgentRect | undefined)[];
  /** What the next `capturePage` calls answer, first to last; once empty, a 1440 x 860 PNG. */
  captures: Uint8Array[];
  /** The content sizes `setContentSize` was given. */
  readonly sizes: { readonly width: number; readonly height: number }[];
  /** What `displays()` answers: one 1920 x 1080 display unless a test sets others. */
  screens: AgentDisplays;
  /** The positions `moveTo` was given, in order. */
  readonly moves: { readonly x: number; readonly y: number }[];
  /** The strip events sent to the page. */
  readonly activity: AgentActivity[];
  /** How many times the orderly quit was requested. */
  quits: number;
  /** What `executeJavaScript` does with a script. */
  onScript: (script: string) => Promise<unknown>;
  /** Runs when `reload()` is called, e.g. to fire the page's `load` event. */
  onReload: (() => void) | undefined;
  /** The page reports an event. */
  fire(event: AgentPageEvent): void;
}

/** A fresh {@link FakeAgentWindow} showing a visible window. */
export const fakeAgentWindow = (): FakeAgentWindow => {
  const handlers: ((event: AgentPageEvent) => void)[] = [];
  const window: FakeAgentWindow = {
    current: visibleWindowState(),
    calls: [],
    scripts: [],
    captureRects: [],
    captures: [],
    sizes: [],
    screens: { all: [DISPLAY], primary: DISPLAY },
    moves: [],
    activity: [],
    quits: 0,
    onScript: () => Promise.resolve(undefined),
    onReload: undefined,
    state: () => window.current,
    showInactive: () => {
      window.calls.push('showInactive');
      window.current = { ...window.current, mode: 'visible', focused: false };
    },
    minimize: () => {
      window.calls.push('minimize');
      window.current = { ...window.current, mode: 'minimized' };
    },
    moveTo: (x, y) => {
      window.calls.push('moveTo');
      window.moves.push({ x, y });
      window.current = { ...window.current, bounds: { ...window.current.bounds, x, y } };
    },
    displays: () => window.screens,
    invalidate: () => {
      window.calls.push('invalidate');
    },
    capturePage: (rect) => {
      window.calls.push('capturePage');
      window.captureRects.push(rect);
      return Promise.resolve(window.captures.shift() ?? fakePng(1440, 860));
    },
    setContentSize: (width, height) => {
      window.calls.push('setContentSize');
      window.sizes.push({ width, height });
      window.current = { ...window.current, contentSize: { width, height } };
    },
    executeJavaScript: (code) => {
      window.scripts.push(code);
      return window.onScript(code);
    },
    reload: () => {
      window.calls.push('reload');
      window.onReload?.();
    },
    onPageEvent: (handler) => {
      handlers.push(handler);
    },
    notifyActivity: (activity) => {
      window.activity.push(activity);
    },
    requestQuit: () => {
      window.quits += 1;
    },
    fire: (event) => {
      for (const handler of handlers) handler(event);
    },
  };
  return window;
};

/** One protocol call the fake saw. */
export interface DebuggerCall {
  readonly method: string;
  readonly params: Readonly<Record<string, unknown>> | undefined;
}

/** An answer computed from the call's parameters; it may throw to reject. */
export type DebuggerAnswerFn = (params: Readonly<Record<string, unknown>> | undefined) => unknown;

/** A DevTools door answering from a table; a method without an answer rejects, so a test notices. */
export interface FakeDebugger extends DebuggerPort {
  readonly calls: DebuggerCall[];
  /** How many times `attach` was called. */
  attachCalls: number;
  /** When set, `attach` rejects with this message (another debugger holds the page). */
  attachFails: string | undefined;
  /** Sets a fixed answer for a method. */
  answer(method: string, value: unknown): void;
  /** Sets an answer computed from the parameters. */
  answerWith(method: string, answer: DebuggerAnswerFn): void;
  /** The calls of one method. */
  callsOf(method: string): DebuggerCall[];
  /** The page sends a protocol event. */
  emit(method: string, params: unknown): void;
  /** The debugger goes away (render process lost, DevTools opened). */
  lose(reason: string): void;
}

/** The commands switched on after an attach, which every fake answers with `{}`. */
const ENABLES = [
  'Runtime.enable',
  'Log.enable',
  'DOM.enable',
  'CSS.enable',
  'Page.enable',
  'Emulation.setFocusEmulationEnabled',
];

const asError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

/** A fresh {@link FakeDebugger}, not attached. */
export const fakeDebugger = (): FakeDebugger => {
  const answers = new Map<string, DebuggerAnswerFn>(ENABLES.map((method) => [method, () => ({})]));
  const events: ((method: string, params: unknown) => void)[] = [];
  const detaches: ((reason: string) => void)[] = [];
  let attached = false;
  const door: FakeDebugger = {
    calls: [],
    attachCalls: 0,
    attachFails: undefined,
    answer: (method, value) => {
      answers.set(method, () => value);
    },
    answerWith: (method, answer) => {
      answers.set(method, answer);
    },
    callsOf: (method) => door.calls.filter((call) => call.method === method),
    attach: () => {
      door.attachCalls += 1;
      if (door.attachFails !== undefined) return Promise.reject(new Error(door.attachFails));
      attached = true;
      return Promise.resolve();
    },
    detach: () => {
      attached = false;
    },
    isAttached: () => attached,
    send: (method, params) => {
      door.calls.push({ method, params });
      const answer = answers.get(method);
      if (answer === undefined) return Promise.reject(new Error(`'${method}' wasn't found`));
      try {
        return Promise.resolve(answer(params));
      } catch (error) {
        return Promise.reject(asError(error));
      }
    },
    onEvent: (handler) => {
      events.push(handler);
    },
    onDetach: (handler) => {
      detaches.push(handler);
    },
    emit: (method, params) => {
      for (const handler of events) handler(method, params);
    },
    lose: (reason) => {
      attached = false;
      for (const handler of detaches) handler(reason);
    },
  };
  return door;
};
