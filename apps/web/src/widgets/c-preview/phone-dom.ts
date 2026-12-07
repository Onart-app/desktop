import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, vi } from 'vitest';

import { PHONE_QUERY } from '../../shared/lib/index.ts';
import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { mounted, stageView, useStubView } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { StubView } from './test-dom.ts';
import type { MountOptions } from './test-harness.ts';
import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

/** The stage's size and the sheet's height in the tests (happy-dom has no layout). */
export const WIDTH = 400;
const HEIGHT = 800;
const SHEET = 400;
/** Where a finger goes down. */
export const START = { x: 200, y: 400 };

/** The clipboard's `writeText`, stubbed by `setupPhone`. */
export const writeText = vi.fn(() => Promise.resolve());

/** Makes the page look as if it was opened from `hostname`: a phone on the network is another device than the PC. */
export function openedFrom(hostname: string): void {
  (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(
    `http://${hostname}:9240/`,
  );
}

/** What `open` gives a test. */
export type Opened = Awaited<ReturnType<typeof openPhone>>;

/** Registers the hooks of a phone-preview test file: a phone-sized `matchMedia`, the clipboard, the toast host. `stubView` is the one of
 * `testing/stub-view.ts`, which the test file imports (a helper here may not).
 */
export function setupPhone(stubViewOf: StubView): void {
  useStubView(stubViewOf);
  let toastHost: ReturnType<typeof mount<typeof CToastHost>>;
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === PHONE_QUERY,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    toastHost = mount(CToastHost, { attachTo: document.body });
  });
  afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
      wrapper.unmount();
    }
    toastHost.unmount();
    clearToasts();
    writeText.mockClear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}

/**
 * Mounts the preview on `frameId` at phone width over a fake `studio` (its `client` is used, the rest
 * is passed through to the test) showing `order`, with the stage 400 × 800, and waits until the frame is loaded.
 */
export const openPhone = async <T extends { client: StudioClient }>(
  studio: T,
  frameId: FrameId,
  order: readonly FrameId[],
  options: MountOptions = {},
) => {
  // the zoom measures the stage: the same size as the swipes read, no padding
  stageView(WIDTH, HEIGHT, { x: 0, y: 0 });
  const view = mountPreview(studio.client, frameId, order, options);
  mounted.push(view.wrapper);
  await until(() => {
    // the info is drawn for a generated and for an uploaded frame alike (an uploaded one has no prompt)
    expect(view.wrapper.find('[data-testid="preview-sheet-body"] .c-preview-info').exists()).toBe(
      true,
    );
  });
  const stage = view.wrapper.find('[data-testid="preview-stage"]').element as HTMLElement;
  vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
    width: WIDTH,
    height: HEIGHT,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: WIDTH,
    bottom: HEIGHT,
    toJSON: () => ({}),
  });
  Object.defineProperty(
    view.wrapper.find('[data-testid="preview-sheet"]').element,
    'offsetHeight',
    { value: SHEET, configurable: true },
  );
  return { ...studio, ...view, stage };
};

/** A pointer event at `at`, `init.t` ms into the test (the swipe reads the speed from it). */
export const pointer = (
  target: Element,
  type: string,
  at: { x: number; y: number },
  init: { t: number; id?: number; kind?: string },
): void => {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: init.id ?? 1,
    pointerType: init.kind ?? 'touch',
    clientX: at.x,
    clientY: at.y,
  });
  Object.defineProperty(event, 'timeStamp', { value: init.t });
  target.dispatchEvent(event);
};

/** A finger from `START` by (dx, dy) in `ms`, in eight steps, lifted at the end. */
export const swipe = async (view: Opened, dx: number, dy: number, ms = 400): Promise<void> => {
  pointer(view.stage, 'pointerdown', START, { t: 0 });
  for (let step = 1; step <= 8; step += 1) {
    const at = { x: START.x + (dx * step) / 8, y: START.y + (dy * step) / 8 };
    pointer(view.stage, 'pointermove', at, { t: (ms * step) / 8 });
  }
  pointer(view.stage, 'pointerup', { x: START.x + dx, y: START.y + dy }, { t: ms });
  await view.wrapper.vm.$nextTick();
};

/** A finger down and moved, not yet lifted. */
export const hold = async (view: Opened, dx: number, dy: number): Promise<void> => {
  pointer(view.stage, 'pointerdown', START, { t: 0 });
  pointer(view.stage, 'pointermove', { x: START.x + dx, y: START.y + dy }, { t: 400 });
  await view.wrapper.vm.$nextTick();
};

/** The track of slides. */
export const trackOf = (view: Opened) => view.wrapper.find('[data-testid="preview-track"]');
/** The phone preview's root. */
export const rootOf = (view: Opened) => view.wrapper.find('[data-testid="preview-phone"]');
/** A custom property's value as a number. */
export const px = (value: string | undefined): number => Number.parseFloat(value ?? 'NaN');

/** The inline custom property `name` of an element. */
export const prop = (element: Element, name: string): string | undefined =>
  (element as HTMLElement).style.getPropertyValue(name) || undefined;

/** The accessible names of the bar's buttons, in order. */
export const barLabels = (view: Opened): (string | undefined)[] =>
  view.wrapper
    .find('[data-testid="preview-bar"]')
    .findAll('button')
    .map((item) => item.attributes('aria-label'));

/** The picture box's inline custom property `name` (`--zoom-x`, `--zoom-y`, `--zoom-s`, `--picture-w`) as text. */
export const pictureProp = (view: Opened, name: string): string | undefined =>
  prop(view.wrapper.find('[data-testid="preview-picture"]').element, name);
