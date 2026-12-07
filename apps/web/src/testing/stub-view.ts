import { vi } from 'vitest';

/** The stage's view in the tests (happy-dom has no layout): its size and the room kept around the picture. */
export interface StubbedView {
  /** Gives the view a new size and tells every `ResizeObserver` of it. */
  resize: (width: number, height: number) => void;
}

/** The real `getComputedStyle`, taken before any test spies on it: a second `stubView` must not wrap its own mock. */
const realComputedStyle = window.getComputedStyle.bind(window);

/**
 * The classes of the views a zoom reads the size and padding of: the stage's, the gallery's phone form's and the light viewer's
 * phone form's; and the phone bar's measured row (it counts its slots from the width).
 */
const VIEW_CLASSES = [
  'c-image-stage__view',
  'c-preview-phone__stage',
  'c-preview-phone__row',
  'c-viewer-phone__stage',
];

/**
 * Gives every `.c-image-stage__view`, `.c-preview-phone__stage` and `.c-viewer-phone__stage` a size and padding and a
 * working `ResizeObserver` (the zoom reads both, and happy-dom reports zeros). Call it before the view is
 * mounted; `vi.restoreAllMocks()` and `vi.unstubAllGlobals()` in the test's `afterEach` put everything back.
 */
export function stubView(
  width = 1000,
  height = 600,
  inset: { x: number; y: number; bottom?: number } = { x: 40, y: 24 },
): StubbedView {
  const size = { width, height };
  // the desktop stage's view, and the phone forms' stages (the same zoom, no padding there but the caller's)
  const isView = (element: Element): boolean =>
    VIEW_CLASSES.some((name) => element.classList.contains(name));
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isView(this) ? size.width : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isView(this) ? size.height : 0;
  });
  // the phone bar's slot is the stylesheet's touch target (44 px), which the bar reads off a drawn slot
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('c-preview-phone__slot') ? 44 : 0;
  });
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element) =>
    isView(element)
      ? ({
          paddingLeft: `${String(inset.x)}px`,
          paddingTop: `${String(inset.y)}px`,
          paddingBottom: `${String(inset.bottom ?? inset.y)}px`,
        } as CSSStyleDeclaration)
      : realComputedStyle(element),
  );
  const observers = new Set<() => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe(): void {
        observers.add(this.callback);
      }
      disconnect(): void {
        observers.delete(this.callback);
      }
    },
  );
  return {
    resize: (nextWidth, nextHeight) => {
      size.width = nextWidth;
      size.height = nextHeight;
      for (const callback of observers) {
        callback();
      }
    },
  };
}
