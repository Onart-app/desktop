import { expect } from 'vitest';

import { until } from '../../testing/until.ts';
import { mountPreview } from './test-harness.ts';

import type { MountedPreview } from './test-harness.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { FrameId } from '@onart/contracts';

/** The `key` a browser sends with a physical `code`, for the named keys and the letters and digits the tests press. */
export const keyNameOf = (code: string): string => {
  const names: Record<string, string> = { Space: ' ', NumpadEnter: 'Enter', Slash: '/' };
  if (names[code] !== undefined) return names[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  return /^Digitd$/.test(code) ? code.slice(5) : code;
};

/** Dispatches a keydown for the physical key `code` on the body and returns the event. */
export const press = (code: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key: keyNameOf(code),
    code,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.body.dispatchEvent(event);
  return event;
};

/** Dispatches a keydown for the physical key `code` on `target` (it bubbles to the window like a real key) and returns the event. */
export const pressOn = (
  target: Element,
  code: string,
  init: KeyboardEventInit = {},
): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key: keyNameOf(code),
    code,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
};

/** The text of the element with this `data-testid`. */
export const text = (wrapper: MountedPreview['wrapper'], testid: string): string =>
  wrapper.find(`[data-testid="${testid}"]`).text();

/** The button with this accessible name; fails the test when there is none. */
export const button = (wrapper: MountedPreview['wrapper'], label: string) => {
  const found = wrapper.find(`button[aria-label="${label}"]`);
  if (!found.exists()) {
    throw new Error(`no button "${label}"`);
  }
  return found;
};

/** The wrappers a test mounted, for the test's `afterEach` to unmount. */
export const mounted: MountedPreview['wrapper'][] = [];

/** The texts of the toasts on screen (needs a mounted `CToastHost`). */
export const toastTexts = (): string[] =>
  [...document.body.querySelectorAll('.c-toast')].map((toast) => toast.textContent.trim());

/** The stage's view in the tests (happy-dom has no layout): see `testing/stub-view.ts`, which the test files hand to `setupZoom` and `setupPhone`. */
export interface StageView {
  /** Gives the view a new size and tells every `ResizeObserver` of it. */
  resize: (width: number, height: number) => void;
}

/** `stubView` of `testing/stub-view.ts`. */
export type StubView = (
  width?: number,
  height?: number,
  inset?: { x: number; y: number },
) => StageView;

let stub: StubView | undefined;

/** Registers the `stubView` the test file imported (a helper here may not import the SPA's fakes itself). */
export function useStubView(factory: StubView): void {
  stub = factory;
}

/** Stubs the stage's view (size, padding, `ResizeObserver`) with the registered `stubView`; call it before mounting. */
export function stageView(...args: Parameters<StubView>): StageView {
  if (stub === undefined) {
    throw new Error('hand `stubView` of testing/stub-view.ts to setupZoom() or setupPhone()');
  }
  return stub(...args);
}

/** Opens the action row's «⋯» menu and returns its rows (the menu is teleported to the body). */
export async function moreRows(wrapper: MountedPreview['wrapper']): Promise<HTMLElement[]> {
  await wrapper.get('[data-testid="preview-more"]').trigger('click');
  await until(() => {
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

/** Mounts the preview on `frameId` over a fake `studio` with the gallery showing `order`, and waits until the frame's info is drawn (not for a closed viewer). */
export async function openPreview<S extends { client: StudioClient }>(
  studio: S,
  frameId: FrameId | null,
  order: readonly FrameId[],
) {
  const view = mountPreview(studio.client, frameId, order);
  mounted.push(view.wrapper);
  if (frameId !== null) {
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
    });
  }
  return { ...studio, ...view };
}
