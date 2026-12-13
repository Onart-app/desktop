import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { isPhone, placeBelow } from '../lib/index.ts';
import { setToastSurface, toastSurface } from './c-toast-host/toasts.ts';

import type { Ref } from 'vue';

/** The part of a `DOMRect` that placement reads: where a layer hangs from. */
export interface AnchorBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What a floating layer (a menu, a popover) asks of `useFloatingLayer`. */
export interface FloatingOptions {
  /** Whether the layer is drawn: open, or inline. */
  shown: Ref<boolean>;
  /** Draw in place, with no floating (the showcase): nothing is placed and no listener is added. */
  inline: () => boolean;
  /** The box the layer hangs from; null leaves it unplaced. */
  anchorBox: () => AnchorBox | null;
  /** The anchor when it is an element: a press on it is the owner's (it toggles), not an outside press. */
  anchorElement: () => HTMLElement | null;
  /** Which anchor edge the layer lines up with. */
  align: () => 'start' | 'end';
  /** The distance kept to the window's edges; the placement's default when absent. */
  margin?: number;
  /** The distance kept to the window's top edge (the bar the layer stands under); `margin` when absent. */
  topEdge?: () => number;
  /** The layer's width in px, for the anchor's box and the viewport. */
  widthFor: (box: AnchorBox, viewport: { width: number; height: number }) => number;
  /** Closes the layer without giving focus back (an outside press, a resize across the phone breakpoint). */
  close: () => void;
  /**
   * A selector for controls of the owner that act without closing the layer: a press on one is no outside press (the
   * queue pill's pause). Absent for a layer with no such control.
   */
  keep?: (() => string | undefined) | undefined;
  /** Called once the layer is drawn and placed (not for `inline`): the owner moves focus into it. */
  opened: () => void;
  /** False for a layer that is no bottom sheet on the phone (a card standing over its anchor); a sheet by default. */
  sheeted?: boolean;
}

/** The root attribute set while any floating layer is open (see `useFloatingLayer`). */
const OPEN_ATTRIBUTE = 'data-floating-layer';
const openLayers = ref(0);

/** The elements a layer is made of: its panel and, as a phone's bottom sheet, the scrim behind it. */
interface LayerParts {
  panel: () => HTMLElement | null;
  scrim: () => HTMLElement | null;
}

/**
 * The open layers in the order they opened: a layer opened from inside another (a row's menu in the memory window) hangs in
 * the body, outside its owner's panel, so the owner reads a press inside a later layer as its own. A bottom sheet's scrim
 * is part of its layer: a tap beside the sheet closes that sheet alone, never the layer under it.
 */
const layerStack: LayerParts[] = [];

/** The panels of the layers open now (a popover, a menu, a phone's sheet): what the toasts stand clear of. */
export function openLayerPanels(): HTMLElement[] {
  return layerStack.flatMap((layer) => layer.panel() ?? []);
}

/** True when `target` is inside the layer `own` or a layer opened after it (a menu opened from inside it), scrim included. */
function inLayer(own: LayerParts, target: EventTarget | null): boolean {
  return (
    target instanceof Node &&
    layerStack
      .slice(Math.max(0, layerStack.indexOf(own)))
      .some(
        (layer) =>
          layer.panel()?.contains(target) === true || layer.scrim()?.contains(target) === true,
      )
  );
}

/**
 * True while any floating layer is open: the shell's top bar gives its drag region up meanwhile, as a class it
 * binds — a scoped `:global(:root[…]) .bar` rule compiles to the root selector alone.
 */
export const floatingLayerOpen = computed(() => openLayers.value > 0);

/** The mark of the toasts' host (`c-toast-host`): a press inside it is no outside press for any open layer. */
const TOAST_HOST = '[data-toast-host]';

/**
 * Whether a press outside a layer still leaves it open: it is on a control of the owner that the layer's `keep` selector names (it acts
 * without closing the layer), or on a toast, which is nobody's layer (pressing its «Скасувати» leaves an open popover open).
 */
function isKeptPress(target: EventTarget | null, keep: string | undefined): boolean {
  return (
    target instanceof Element &&
    ((keep !== undefined && target.closest(keep) !== null) || target.closest(TOAST_HOST) !== null)
  );
}

/** Counts a layer in or out of `openLayers` and keeps the root attribute in step with the count. */
function markOpen(open: boolean): void {
  openLayers.value = Math.max(0, openLayers.value + (open ? 1 : -1));
  const root = document.documentElement;
  if (openLayers.value > 0) {
    root.setAttribute(OPEN_ATTRIBUTE, '');
  } else {
    root.removeAttribute(OPEN_ATTRIBUTE);
  }
}

/**
 * One layer's share in `openLayers` and its place in `layerStack`: `mark` counts it in and puts the layer on top once,
 * `unmark` counts it out and takes it off once (both safe to repeat).
 */
function openMark(layer: LayerParts): { mark: () => void; unmark: () => void } {
  let counted = false;
  return {
    mark: () => {
      if (!counted) {
        counted = true;
        markOpen(true);
        layerStack.push(layer);
      }
    },
    unmark: () => {
      if (counted) {
        counted = false;
        markOpen(false);
        layerStack.splice(layerStack.indexOf(layer), 1);
      }
    },
  };
}

/** How the layer sits against its anchor: its edge, and the distance to the window's edges when the owner asks for one. */
const placementOf = (options: FloatingOptions): Parameters<typeof placeBelow>[3] => ({
  align: options.align(),
  ...(options.margin === undefined ? {} : { margin: options.margin }),
  ...(options.topEdge === undefined ? {} : { top: options.topEdge() }),
});

/** Where a measured layer goes under `box`; undefined when it is not drawn any more. */
function placeMeasured(
  el: HTMLElement | null,
  box: AnchorBox,
  viewport: { width: number; height: number },
  placement: Parameters<typeof placeBelow>[3],
) {
  return el === null
    ? undefined
    : placeBelow(box, { width: el.offsetWidth, height: el.offsetHeight }, viewport, placement);
}

/**
 * While a layer is open as a phone's bottom sheet its panel is the toasts' surface: they stand on its top edge, never over its
 * buttons. The toasts go back to the page when it closes or unmounts, unless another surface took them since.
 */
function useSheetToastSurface(
  shown: Ref<boolean>,
  sheet: Ref<boolean>,
  panel: Ref<HTMLElement | null>,
): void {
  let held: HTMLElement | null = null;
  const release = (): void => {
    if (held !== null && toastSurface.value === held) {
      setToastSurface(null);
    }
    held = null;
  };
  watch(
    [shown, sheet, panel],
    ([isShown, isSheet, el]) => {
      if (isShown && isSheet && el !== null) {
        held = el;
        setToastSurface(el, 'above');
      } else {
        release();
      }
    },
    { flush: 'post' },
  );
  onBeforeUnmount(release);
}

/**
 * What `c-menu` and `c-popover` share: a layer that hangs under its anchor with
 * `placeBelow`, flips above when there is no room, becomes a bottom sheet on the phone, closes on a
 * press outside and follows a window resize (it re-places itself, and closes only when the width crosses
 * the phone breakpoint). While one is open, `<html data-floating-layer>` is set: in the shell the top bar is the window's drag
 * region and Electron gives the page no press on it, so the bar (`c-top-bar_app`) is no drag region meanwhile and a press on
 * its empty part closes the layer like any other outside press. The owner renders `panel` and the numbers it returns (as custom properties)
 * and decides what `close` and `opened` do. Call it in `setup`.
 */
export function useFloatingLayer(options: FloatingOptions) {
  const panel = ref<HTMLElement | null>(null);
  const scrim = ref<HTMLElement | null>(null);
  const sheet = ref(false);
  const ready = ref(false);
  const x = ref(0);
  const y = ref(0);
  const width = ref(0);
  const maxHeight = ref(0);
  /** The layer as it is now (after an await its panel may be gone). */
  const layer: LayerParts = { panel: () => panel.value, scrim: () => scrim.value };

  /** Sizes the layer for its anchor, measures it, then places it where it fits. */
  async function place(): Promise<void> {
    const box = options.anchorBox();
    if (box === null || panel.value === null) {
      return;
    }
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    width.value = options.widthFor(box, viewport);
    maxHeight.value = 0;
    await nextTick();
    const spot = placeMeasured(layer.panel(), box, viewport, placementOf(options));
    x.value = spot?.left ?? x.value;
    y.value = spot?.top ?? y.value;
    maxHeight.value = spot?.maxHeight ?? 0;
  }

  function onOutside({ target }: Event): void {
    const inside = inLayer(layer, target);
    const onAnchor = target instanceof Node && options.anchorElement()?.contains(target) === true;
    if (!inside && !onAnchor && !isKeptPress(target, options.keep?.())) {
      options.close();
    }
  }

  const asSheet = (): boolean => options.sheeted !== false && isPhone();

  function onResize(): void {
    if (sheet.value !== asSheet()) {
      options.close();
    } else if (!sheet.value) {
      void place();
    }
  }

  const open = openMark(layer);

  function removeListeners(): void {
    open.unmark();
    document.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('resize', onResize);
  }

  async function onOpen(): Promise<void> {
    const inline = options.inline();
    sheet.value = !inline && asSheet();
    ready.value = false;
    if (!inline) {
      open.mark();
      document.addEventListener('pointerdown', onOutside, true);
      window.addEventListener('resize', onResize);
    }
    await nextTick();
    if (!inline && !sheet.value) {
      await place();
    }
    ready.value = true;
    if (!inline) {
      await nextTick();
      options.opened();
    }
  }

  useSheetToastSurface(options.shown, sheet, panel);
  watch(options.shown, (isShown) => {
    if (isShown) {
      void onOpen();
    } else {
      removeListeners();
    }
  });
  onMounted(() => {
    if (options.shown.value) {
      void onOpen();
    }
  });
  onBeforeUnmount(removeListeners);

  return { panel, scrim, sheet, ready, x, y, width, maxHeight, place };
}
