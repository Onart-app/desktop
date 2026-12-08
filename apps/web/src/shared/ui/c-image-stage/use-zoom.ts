import { computed, ref, watch } from 'vue';

import { zoomsByWheel } from '../../lib/index.ts';
import { useLayerFlags } from './use-layer-flags.ts';
import { useTouchZoom } from './use-touch-zoom.ts';
import { useZoomPan } from './use-zoom-pan.ts';
import { onButton, pointIn } from './view-point.ts';
import {
  actualScale,
  bottomInset,
  canStep,
  carryOver,
  doubleClickScale,
  fitScale,
  fitted,
  isActual,
  isFit,
  levelPercent,
  panBy,
  resized,
  scaleLimits,
  settled,
  stepScale,
  toImage,
  wheelDelta,
  wheelFactor,
  zoomTo,
} from './zoom.ts';

import type { TouchEnv, TouchZoom } from './use-touch-zoom.ts';
import type { Point, Scene, Size, View, Zoom } from './zoom.ts';
import type { Ref } from 'vue';

/** What `useZoom` can be told besides the view, the corners and the frame. */
export interface ZoomOptions {
  /** Holds the picture at fit while true. */
  locked?: Readonly<Ref<boolean>>;
  /** The comparison's second pane. */
  mirror?: Readonly<Ref<HTMLElement | null>> | undefined;
  /**
   * The owner's tool is on: it has the left button and a single finger, so neither pans the picture (Space-drag, the middle button,
   * the wheel and two fingers still do) and a double click or a double tap does not toggle the zoom.
   */
  tool?: Readonly<Ref<boolean>> | undefined;
}

/** What a key or the segmented control asks of the picture. */
export type ZoomCommand = 'in' | 'out' | 'fit' | 'actual';

/** What `useZoom` gives the stage. */
export interface ZoomState {
  /** Where the picture is in the view and its scale. */
  zoom: Readonly<Ref<Zoom>>;
  /** The picture is placed: its frame is known and the view has a size. */
  ready: Readonly<Ref<boolean>>;
  /** Not at fit: the picture can be panned (Space arms instead of closing; the chevrons go `scrim`). */
  zoomed: Readonly<Ref<boolean>>;
  /** Which segment is lit: fit, exactly 100%, or neither. */
  mark: Readonly<Ref<'fit' | 'actual' | ''>>;
  /** The live percent of device pixels, shown only when `mark` is ''. */
  percent: Readonly<Ref<number>>;
  /** Zoomed in past 100 % (never at fit): the original gets `image-rendering: pixelated`. */
  crisp: Readonly<Ref<boolean>>;
  /** «100%» and Shift+0 have somewhere to go: a picture is placed (a small frame goes down to 100 % from its larger fit). */
  canActual: Readonly<Ref<boolean>>;
  /** A `+` step has somewhere to go: false at the top level (1600 % of device pixels) and before the picture is placed. */
  canIn: Readonly<Ref<boolean>>;
  /** A `−` step has somewhere to go: false at fit and before the picture is placed. */
  canOut: Readonly<Ref<boolean>>;
  /** A gesture runs: the box gets `will-change: transform` (wheel: until 150 ms without events; drags: until release). */
  moving: Readonly<Ref<boolean>>;
  /** A key or double-click change: the box animates at the `base` duration (0 under reduced motion). */
  animated: Readonly<Ref<boolean>>;
  /** A drag moves the picture right now (cursor `grabbing`). */
  dragging: Readonly<Ref<boolean>>;
  /** Space is held while zoomed: cursor `grab`. */
  armed: Readonly<Ref<boolean>>;
  /** A key or the segmented control: zoom around the view's centre. */
  command: (what: ZoomCommand) => void;
  /** A wheel event over the stage (`overView`: over the picture's area, else over the footer: zoom at the centre). */
  onWheel: (event: WheelEvent, overView: boolean) => void;
  /** `pointerdown` on the view: a left drag (zoomed or armed) or the middle button (always) pans. */
  onPointerDown: (event: PointerEvent) => void;
  /** `dblclick` on the view: fit → 100 % (200 % where fit is past 100%) at the clicked point; any other level → fit. */
  onDoubleClick: (event: MouseEvent) => void;
  /** The frame changed: the next picture gets the same scale and spot when it has the same size, else fit. */
  step: () => void;
  /** The image pixel under a point of the view (view-relative px), or `undefined` while the picture is not placed. */
  toImage: (point: Point) => Point | undefined;
  /** The phone's fingers: a pinch zooms and moves the picture, one finger pans it when it is zoomed. */
  touch: TouchZoom;
  /** Space went down while zoomed: arms the pan and forgets earlier drags (a held key's repeats do nothing). */
  hold: () => void;
  /** Space went up: disarms, and tells whether a drag moved the picture since `hold`. */
  release: () => boolean;
}

/**
 * A box that floats over one of the view's corners, at the top or at the bottom («Назад» at the top-left;
 * in «На всю область» the readout at the bottom-left and the zoom group at the bottom-right): how far it
 * reaches from its own side's edge (its far edge plus the gap kept around it) and how far in from its own top or
 * bottom edge (its far edge plus the same gap). A centred picture has the same room above and below, so a bottom box
 * is judged exactly like a top one.
 */
export interface Corner {
  /** The view's edge it stands at. */
  readonly side: 'left' | 'right';
  /** From that edge to the button's far edge, plus the gap. */
  readonly reach: number;
  /** From the view's top (a box at the top) or bottom (a box at the bottom) to the box's far edge, plus the gap. */
  readonly room: number;
}

/** What `useViewSize` measures: the view, and the boxes floating over its corners. */
export interface Measured {
  readonly view: View;
  readonly corners: readonly Corner[];
}

/** A view that has not been measured. */
const NO_VIEW: View = { width: 0, height: 0, insetX: 0, insetY: 0 };
const NOT_MEASURED: Measured = { view: NO_VIEW, corners: [] };

/**
 * The view a picture is fitted in. The view's own padding is the room kept around the picture; only when the fitted
 * box would reach into a floating box (its top edge, equally its bottom edge, within the box's `room` and its side
 * edge inside its `reach`) does the fit use the largest such `room` at the top and the bottom instead, so a portrait
 * picture is as large as in a view without boxes and a wide one still clears them.
 */
export function clearOfCorner(measured: Measured, image: Size): View {
  const { view, corners } = measured;
  if (corners.length === 0 || !roomy(view) || !roomy(image)) {
    return view;
  }
  const scale = fitScale(image, view);
  const top = fitted(image, view).y;
  const left = (view.width - image.width * scale) / 2;
  const right = (view.width + image.width * scale) / 2;
  const reaching = corners.filter(
    (corner) =>
      corner.room > view.insetY &&
      top < corner.room &&
      (corner.side === 'left' ? left < corner.reach : right > view.width - corner.reach),
  );
  return reaching.length === 0
    ? view
    : {
        ...view,
        insetY: Math.max(...reaching.map((corner) => corner.room)),
        insetBottom: Math.max(bottomInset(view), ...reaching.map((corner) => corner.room)),
      };
}

/** Whether a view of this size can place a picture. */
const roomy = (view: Size): boolean => view.width > 0 && view.height > 0;

/** Where a floating box stands in the view: its reach and room (none while it is not drawn). */
function measureCorner(view: HTMLElement, button: HTMLElement | null): Corner | undefined {
  if (button === null) {
    return undefined;
  }
  const outer = view.getBoundingClientRect();
  const inner = button.getBoundingClientRect();
  // a box nearer the top edge is a top one; the gap it keeps from that edge is kept on its other sides too
  const atTop = inner.top - outer.top <= outer.bottom - inner.bottom;
  const gap = atTop ? inner.top - outer.top : outer.bottom - inner.bottom;
  if (inner.width <= 0 || gap < 0) {
    return undefined;
  }
  const left = inner.left - outer.left < outer.right - inner.right;
  return {
    side: left ? 'left' : 'right',
    reach: (left ? inner.right - outer.left : outer.right - inner.left) + gap,
    room: (atTop ? inner.bottom - outer.top : outer.bottom - inner.top) + gap,
  };
}

/**
 * The view's size and padding (the room kept around the picture at fit), the boxes over its corners and the
 * screen's pixel ratio, measured when the element appears and whenever it resizes; `changed` hears the old and the
 * new measures.
 */
function useViewSize(
  view: Ref<HTMLElement | null>,
  corners: Ref<readonly (HTMLElement | null)[]>,
  changed: (before: Measured, after: Measured) => void,
): { size: Ref<Measured>; dpr: Ref<number> } {
  const size = ref<Measured>(NOT_MEASURED);
  const dpr = ref(1);

  function measure(): void {
    const element = view.value;
    if (element === null) {
      return;
    }
    const style = getComputedStyle(element);
    const bottom = Number.parseFloat(style.paddingBottom);
    const after: Measured = {
      view: {
        width: element.clientWidth,
        height: element.clientHeight,
        insetX: Number.parseFloat(style.paddingLeft) || 0,
        insetY: Number.parseFloat(style.paddingTop) || 0,
        ...(Number.isNaN(bottom) ? {} : { insetBottom: bottom }),
      },
      corners: corners.value.flatMap((button) => measureCorner(element, button) ?? []),
    };
    const before = size.value;
    dpr.value = window.devicePixelRatio || 1;
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      size.value = after;
      changed(before, after);
    }
  }

  // a button appears with the full-area view, in the same patch that resizes the view; this covers the rest
  watch(corners, measure, { flush: 'post' });
  watch(
    view,
    (element, _before, onCleanup) => {
      if (element === null) {
        return;
      }
      measure();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        onCleanup(() => {
          observer.disconnect();
        });
      }
    },
    { flush: 'post' },
  );
  return { size, dpr };
}

/** The picture's placement in its view: the zoom and everything read off it. */
interface Placement {
  zoom: Ref<Zoom>;
  ready: Readonly<Ref<boolean>>;
  fit: Readonly<Ref<boolean>>;
  zoomed: Readonly<Ref<boolean>>;
  mark: Readonly<Ref<'fit' | 'actual' | ''>>;
  percent: Readonly<Ref<number>>;
  crisp: Readonly<Ref<boolean>>;
  canActual: Readonly<Ref<boolean>>;
  /** The view's size and the pixel ratio with the picture's size, or `undefined` while it cannot be placed. */
  scene: () => Scene | undefined;
  /** The frame changed: the next picture is carried over or fitted. */
  step: () => void;
}

/**
 * Where the picture is: fit on the first placement, `carryOver` after `step()`, `resized` when the view changes.
 * `image` is the pixel size of the frame shown, `undefined` until it is known.
 */
function usePlacement(
  view: Ref<HTMLElement | null>,
  corners: Ref<readonly (HTMLElement | null)[]>,
  image: Ref<Size | undefined>,
): Placement {
  const zoom = ref<Zoom>({ scale: 1, x: 0, y: 0 });
  const placed = ref(false);
  /** A fit or a carry-over waits for the frame's size and the view's. */
  let pending = true;
  /** The size of the picture the current zoom belongs to. */
  let shown: Size | undefined;

  const { size, dpr } = useViewSize(view, corners, (before, after) => {
    if (image.value !== undefined && !pending) {
      zoom.value = resized(zoom.value, clearOfCorner(before, image.value), {
        image: image.value,
        view: clearOfCorner(after, image.value),
        dpr: dpr.value,
      });
    } else {
      place();
    }
  });
  /** The view the shown picture is fitted in (see `clearOfCorner`). */
  const fitView = computed<View>(() =>
    image.value === undefined ? size.value.view : clearOfCorner(size.value, image.value),
  );
  const ready = computed(() => placed.value && image.value !== undefined && roomy(size.value.view));
  const scene = (): Scene | undefined =>
    ready.value && image.value !== undefined
      ? { image: image.value, view: fitView.value, dpr: dpr.value }
      : undefined;

  /** Places the picture of a new frame once both its size and the view's are known. */
  function place(): void {
    const next = image.value;
    if (!pending || next === undefined || !roomy(size.value.view)) {
      return;
    }
    const where = { image: next, view: clearOfCorner(size.value, next), dpr: dpr.value };
    zoom.value =
      shown === undefined ? fitted(next, where.view) : carryOver(zoom.value, shown, where);
    shown = next;
    pending = false;
    placed.value = true;
  }
  watch(image, place);

  const fit = computed(
    () => image.value === undefined || isFit(zoom.value, image.value, fitView.value),
  );
  const mark = computed<'fit' | 'actual' | ''>(() => {
    if (!ready.value) {
      return '';
    }
    return fit.value ? 'fit' : isActual(zoom.value, dpr.value) ? 'actual' : '';
  });
  return {
    zoom,
    ready,
    fit,
    zoomed: computed(() => ready.value && !fit.value),
    mark,
    percent: computed(() => levelPercent(zoom.value.scale, dpr.value)),
    // sharp pixels are for inspecting: the fitted view is smooth even where a small frame is enlarged to fit
    crisp: computed(() => !fit.value && zoom.value.scale * dpr.value > 1.001),
    canActual: computed(() => image.value !== undefined),
    scene,
    step: () => {
      pending = true;
      place();
    },
  };
}

/** What the gestures read besides the placement: where an event lies in the view, the scene they may move, whether the owner's tool is on. */
interface GestureReads {
  local: (event: MouseEvent) => Point;
  scene: () => Scene | undefined;
  tool: () => boolean;
}

/** What the keys, the wheel and the double-click do to the picture (`flags` animate or promote the layer). */
function useCommands(
  place: Placement,
  flags: ReturnType<typeof useLayerFlags>,
  reads: GestureReads,
) {
  /** Zooms to `scale` around `point`, or around the view's centre. */
  function zoomAt(scene: Scene, scale: number, point?: Point): void {
    const centre = { x: scene.view.width / 2, y: scene.view.height / 2 };
    place.zoom.value = zoomTo(place.zoom.value, scale, point ?? centre, scene);
  }

  function command(what: ZoomCommand): void {
    const scene = reads.scene();
    if (scene === undefined) {
      return;
    }
    flags.animate();
    if (what === 'fit') {
      place.zoom.value = fitted(scene.image, scene.view);
    } else if (what === 'actual') {
      // a small frame that fit draws larger goes down to 100 % too
      const actual = actualScale(scene.dpr);
      zoomAt({ ...scene, floor: actual }, actual);
    } else {
      const limits = scaleLimits(scene.image, scene.view, scene.dpr);
      const direction = what === 'in' ? 1 : -1;
      zoomAt(scene, stepScale(place.zoom.value.scale, direction, limits, actualScale(scene.dpr)));
    }
  }

  function onWheel(event: WheelEvent, overView: boolean): void {
    const scene = reads.scene();
    if (scene === undefined) {
      return;
    }
    flags.touch();
    if (zoomsByWheel(event)) {
      const { deltaX, deltaY, deltaMode } = event;
      const { dy } = wheelDelta({ deltaX, deltaY, deltaMode, shiftKey: false }, scene.view.height);
      zoomAt(
        scene,
        place.zoom.value.scale * wheelFactor(dy),
        overView ? reads.local(event) : undefined,
      );
    } else {
      const { dx, dy } = wheelDelta(event, scene.view.height);
      place.zoom.value = panBy(place.zoom.value, { x: -dx, y: -dy }, scene.image, scene.view);
    }
  }

  function onDoubleClick(event: MouseEvent): void {
    const scene = reads.scene();
    // with the owner's tool on, a double click or tap is two strokes, not a zoom
    if (scene === undefined || onButton(event) || reads.tool()) {
      return;
    }
    flags.animate();
    if (place.fit.value) {
      zoomAt(scene, doubleClickScale(scene.image, scene.view, scene.dpr), reads.local(event));
    } else {
      place.zoom.value = fitted(scene.image, scene.view);
    }
  }

  return { command, onWheel, onDoubleClick };
}

/** What the touch gestures read of the placement and do to it (`flags` promote and animate the layer). */
function touchEnv(
  place: Placement,
  flags: ReturnType<typeof useLayerFlags>,
  reads: GestureReads,
): TouchEnv {
  return {
    scene: reads.scene,
    zoom: () => place.zoom.value,
    set: (next) => {
      place.zoom.value = next;
    },
    // one finger pans a zoomed picture, unless the owner's tool has it
    zoomed: () => place.zoomed.value && !reads.tool(),
    hold: flags.hold,
    moved: flags.touch,
    settle: () => {
      const scene = reads.scene();
      if (scene !== undefined) {
        flags.animate();
        place.zoom.value = settled(place.zoom.value, scene.image, scene.view);
      }
    },
    local: reads.local,
  };
}

/**
 * The state and the gestures of the preview's zoom: the pure math is `zoom.ts`, this only holds the
 * numbers and reads the events. `view` is the stage's element (its size and its computed padding are watched);
 * `corners` are the elements of the boxes floating over its corners, top or bottom (`null` while one is not drawn; the phone
 * has none): a picture whose fitted box would reach into one is fitted again clear of it (`clearOfCorner`); `image`
 * is the pixel size of the frame shown, `undefined` until it is known: pass the original's size, not a preview's.
 * The touch gestures (a pinch, a one-finger pan, the phone form) are `touch`, from `use-touch-zoom.ts`.
 * `options.locked` holds the picture at fit (a viewer whose size is only the stand-in's): no key, wheel, drag, double
 * click or finger changes it, and `canIn`, `canOut` and `canActual` are false, until it is false again. `options.mirror` is a second
 * pane laid out exactly like the view (the comparison's «Поруч»): a point on it is read from its own corner. `options.tool`
 * hands the left button, a single finger and the double click to the owner (see `ZoomOptions.tool`); `toImage` reads a view
 * point as an image pixel, so the owner's strokes land on the frame's own pixels at any zoom.
 */
export function useZoom(
  view: Ref<HTMLElement | null>,
  corners: Ref<readonly (HTMLElement | null)[]>,
  image: Ref<Size | undefined>,
  options: ZoomOptions = {},
): ZoomState {
  const { locked, mirror } = options;
  const place = usePlacement(view, corners, image);
  const flags = useLayerFlags();
  const armed = ref(false);
  const tooled = (): boolean => options.tool?.value === true;
  /** The scene while the zoom is free: none while it is `locked`, so no gesture finds a picture to move. */
  const freeScene = (): Scene | undefined => (locked?.value === true ? undefined : place.scene());
  const local = (event: MouseEvent): Point => pointIn(view.value, mirror?.value ?? null, event);
  const reads: GestureReads = { local, scene: freeScene, tool: tooled };
  const commands = useCommands(place, flags, reads);
  const panning = useZoomPan({ zoom: place.zoom, scene: place.scene, flags });

  function onPointerDown(event: PointerEvent): void {
    const middle = event.button === 1;
    // the left button pans a zoomed picture, or any picture while Space is held; with the owner's tool on, only Space
    const left = event.button === 0 && (armed.value || (place.zoomed.value && !tooled()));
    if (freeScene() === undefined || onButton(event) || !(middle || left)) {
      return;
    }
    if (middle) {
      // no autoscroll cross
      event.preventDefault();
    }
    panning.pan.start(event, middle);
  }

  /** Whether a key step in `direction` moves the picture: the stage's − and + stand down where it would not. */
  const canGo = (direction: 1 | -1) =>
    computed(() => {
      const scene = freeScene();
      return (
        scene !== undefined &&
        canStep(place.zoom.value.scale, direction, scaleLimits(scene.image, scene.view, scene.dpr))
      );
    });

  return {
    zoom: place.zoom,
    ready: place.ready,
    zoomed: place.zoomed,
    mark: place.mark,
    percent: place.percent,
    crisp: place.crisp,
    canActual: computed(() => place.canActual.value && locked?.value !== true),
    canIn: canGo(1),
    canOut: canGo(-1),
    moving: flags.moving,
    animated: flags.animated,
    dragging: panning.pan.dragging,
    armed,
    ...commands,
    onPointerDown,
    touch: useTouchZoom(touchEnv(place, flags, reads)),
    step: place.step,
    toImage: (point) => (place.ready.value ? toImage(place.zoom.value, point) : undefined),
    hold: () => {
      if (!armed.value) {
        armed.value = true;
        panning.rearm();
      }
    },
    release: () => {
      armed.value = false;
      return panning.moved();
    },
  };
}
