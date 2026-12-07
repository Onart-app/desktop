import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { nextTick } from 'vue';

import { keyNameOf } from './test-dom.ts';

import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { mounted, stageView, text, useStubView } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { StageView, StubView } from './test-dom.ts';
import type { MountedPreview, MountOptions } from './test-harness.ts';
import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

/** What `openZoom` gives a zoom test: the mounted preview and the stubbed stage view. */
export type ZoomOpened = MountedPreview & { view: StageView };

/** Registers the hooks of a zoom-test file: the clipboard, the toast host and a clean `localStorage`. `stubView` is the one of
 * `testing/stub-view.ts`, which the test file imports (a helper here may not).
 */
export function setupZoom(stubViewOf: StubView): void {
  useStubView(stubViewOf);
  let toastHost: ReturnType<typeof mount<typeof CToastHost>>;
  beforeEach(() => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
    toastHost = mount(CToastHost, { attachTo: document.body });
    localStorage.clear();
  });
  afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
      wrapper.unmount();
    }
    toastHost.unmount();
    clearToasts();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });
}

/**
 * Mounts the preview on `frameId` over the fake `studio` showing `order`, with the stage view 1000 × 600 (40 px of
 * room at the sides, 24 above and below), and waits until the frame is drawn. The fake frames are 1024 × 1536:
 * at fit they are 36%.
 */
export async function openZoom(
  studio: { client: StudioClient },
  frameId: FrameId,
  order: readonly FrameId[],
  options: MountOptions = {},
): Promise<ZoomOpened> {
  const view = stageView();
  const mountedPreview = mountPreview(studio.client, frameId, order, options);
  mounted.push(mountedPreview.wrapper);
  await until(() => {
    expect(mountedPreview.wrapper.find('[data-testid="preview-picture"]').exists()).toBe(true);
  });
  await nextTick();
  return { ...mountedPreview, view };
}

/** Steps to another frame the way the page does: it hears `open` and hands the new id back. */
export async function showFrame(opened: ZoomOpened, id: FrameId): Promise<void> {
  await opened.wrapper.setProps({ frameId: id });
  await until(() => {
    expect(opened.wrapper.find('[data-testid="preview-image"]').attributes('src')).toBe(
      `/files/${id}`,
    );
    expect(opened.wrapper.find('[data-testid="preview-picture"]').exists()).toBe(true);
  });
  await nextTick();
}

/** The segments of «Вписати | 100%» that are lit. */
export const lit = (opened: ZoomOpened): string[] =>
  opened.wrapper
    .findAll('.c-image-stage__foot .c-segmented button')
    .filter((item) => item.attributes('aria-pressed') === 'true')
    .map((item) => item.text());

/** The live percent beside the counter (its no-break space as a plain one), or '' when it is not shown. */
export const level = (opened: ZoomOpened): string =>
  opened.wrapper.find('[data-testid="preview-level"]').exists()
    ? text(opened.wrapper, 'preview-level').replace(/\s/g, ' ')
    : '';

/** The stage's view, where the gestures land. */
export const viewOf = (opened: ZoomOpened) => opened.wrapper.find('[data-testid="preview-view"]');

/** A custom property of the picture box (`--zoom-x`, `--zoom-y`, `--zoom-s`) as a number. */
export const picturePx = (opened: ZoomOpened, name: '--zoom-x' | '--zoom-y' | '--zoom-s'): number =>
  Number.parseFloat(
    (
      opened.wrapper.find('[data-testid="preview-picture"]').element as HTMLElement
    ).style.getPropertyValue(name),
  );

/**
 * Dispatches a wheel event on `target` and returns it. happy-dom's `WheelEvent` has no modifier keys or position, so
 * the event is a `MouseEvent` carrying the wheel's deltas.
 */
export function wheel(
  target: Element,
  init: {
    deltaX?: number;
    deltaY?: number;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    clientX?: number;
    clientY?: number;
  } = {},
): WheelEvent {
  const { deltaX = 0, deltaY = 100, ...mouse } = init;
  const event = new MouseEvent('wheel', { bubbles: true, cancelable: true, ...mouse });
  Object.defineProperties(event, {
    deltaX: { value: deltaX },
    deltaY: { value: deltaY },
    deltaMode: { value: 0 },
  });
  target.dispatchEvent(event);
  return event as WheelEvent;
}

/** Dispatches a keyup for the physical key `code` on the body and returns the event. */
export function keyup(code: string): KeyboardEvent {
  const event = new KeyboardEvent('keyup', {
    key: keyNameOf(code),
    code,
    bubbles: true,
    cancelable: true,
  });
  document.body.dispatchEvent(event);
  return event;
}

/** Dispatches a pointer event of `type` at view position (`x`, `y`) on `target`; the button stays held until a `pointerup` or `pointercancel`. */
export function firePointer(
  target: EventTarget,
  type: string,
  init: { x: number; y: number; button?: number; alt?: boolean },
): void {
  const released = type === 'pointerup' || type === 'pointercancel';
  // `button` 0, 1, 2 (left, middle, right) as the bits of `buttons`
  const held = [1, 4, 2][init.button ?? 0] ?? 1;
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: init.x,
      clientY: init.y,
      button: init.button ?? 0,
      altKey: init.alt === true,
      buttons: released ? 0 : held,
    }),
  );
}
