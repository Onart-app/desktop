/**
 * Fakes for an app instance's ports: a screen of given displays and an
 * agent host that records what the shell asked of it. `fakeInstanceShell()` is `fakeShell()` with them
 * in place. Only test files import this file.
 */
import { fakeShell } from './fakes.ts';

import type { FakeShell, FakeWindows } from './fakes.ts';
import type { FakeWindow } from './fakes-window.ts';
import type {
  AgentHostHandle,
  AgentHostInput,
  AgentHostPort,
  DisplayBounds,
  ScreenPort,
  ShellPorts,
} from '../ports.ts';

/** A screen that reports the displays a test sets. */
export interface FakeScreen extends ScreenPort {
  displaysNow: DisplayBounds[];
  /** The primary display's work area: a taskbar's worth less than the first display. */
  workArea: DisplayBounds;
}

/** A fresh {@link FakeScreen}: one 1920 x 1080 display at the origin. */
const fakeScreen = (): FakeScreen => {
  const screen: FakeScreen = {
    displaysNow: [{ x: 0, y: 0, width: 1920, height: 1080 }],
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    displays: () => screen.displaysNow,
    primaryWorkArea: () => screen.workArea,
  };
  return screen;
};

/** An agent host that keeps the inputs it was started with and lets a test set the last request time. */
export interface FakeAgentHost extends AgentHostPort {
  /** Every start, in order. */
  readonly started: AgentHostInput[];
  /** Epoch milliseconds the running API reports as its last request. */
  lastRequest: number;
  /** How many times the API was stopped. */
  stops: number;
  /** Makes the next start reject with this message. */
  failWith: string | undefined;
}

/** A fresh {@link FakeAgentHost}. */
export const fakeAgentHost = (): FakeAgentHost => {
  const host: FakeAgentHost = {
    started: [],
    lastRequest: 0,
    stops: 0,
    failWith: undefined,
    start: (input) => {
      if (host.failWith !== undefined) return Promise.reject(new Error(host.failWith));
      host.started.push(input);
      const handle: AgentHostHandle = {
        lastRequestAt: () => host.lastRequest,
        stop: () => {
          host.stops += 1;
          return Promise.resolve();
        },
      };
      return Promise.resolve(handle);
    },
  };
  return host;
};

/** {@link FakeShell} with the instance ports in place. */
export interface FakeInstanceShell extends FakeShell {
  readonly screen: FakeScreen;
  readonly agent: FakeAgentHost;
}

/** Fresh fake ports for an app instance (`ports` carries the screen and the agent host; the clock comes with `fakeShell()`). */
export const fakeInstanceShell = (): FakeInstanceShell => {
  const base = fakeShell();
  const screen = fakeScreen();
  const agent = fakeAgentHost();
  const ports: ShellPorts = { ...base.ports, screen, agent };
  return { ...base, ports, screen, agent };
};

/** The one window the shell made; fails the test when there is none or more than one. */
export const onlyWindow = (windows: FakeWindows): FakeWindow => {
  const [window, ...rest] = windows.created;
  if (window === undefined || rest.length > 0) {
    throw new Error(`expected one window, found ${String(windows.created.length)}`);
  }
  return window;
};

/** The one start the agent host got; fails the test when there is none or more than one. */
export const onlyStart = (host: FakeAgentHost): AgentHostInput => {
  const [input, ...rest] = host.started;
  if (input === undefined || rest.length > 0) {
    throw new Error(`expected one agent start, found ${String(host.started.length)}`);
  }
  return input;
};
