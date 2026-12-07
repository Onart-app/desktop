import { isFinger } from '../../lib/index.ts';
import { onButton, pointIn } from './view-point.ts';

import type { Ref } from 'vue';
import type { ZoomState } from './use-zoom.ts';
import type { Point } from './zoom.ts';

/**
 * What the stage tells the owner of a tool (`tool` prop on): `down` a press the tool owns (the owner follows it from here, as
 * `trackPress` does), `hover` a mouse moved over the view with no press, `leave` it left the view, `cancel` a second finger
 * turned the press into a pinch (the owner drops what it began).
 */
export type ToolPhase = 'down' | 'hover' | 'leave' | 'cancel';

/**
 * The `tool` listener of an owner whose press begins a drag (the crop's rectangle, the layout boxes): `begin` takes the press, `drop`
 * ends what it began when a pinch takes over; a hover or a leave has nothing to show.
 */
export function pressListener(
  begin: (event: PointerEvent) => void,
  drop: () => void,
): (phase: ToolPhase, event: PointerEvent) => void {
  return (phase, event) => {
    if (phase === 'down') {
      begin(event);
    } else if (phase === 'cancel') {
      drop();
    }
  };
}

/** The part of a pointer event the routing reads. */
type ToolPointer = Pick<PointerEvent, 'button' | 'pointerType'>;

/**
 * Whether a press belongs to the owner's tool: the left button of a mouse, or the tip of a single finger or pen. The middle button,
 * a pen's barrel button, Space-drag (`armed`: the left button pans then) and a second finger (`pinching`: two fingers zoom) stay
 * with the zoom.
 */
function ownsPress(event: ToolPointer, armed: boolean, pinching: boolean): boolean {
  return event.button === 0 && (isFinger(event.pointerType) ? !pinching : !armed);
}

/** Whether the press just made a finger the second one: the tool's press, if any, is now a pinch. */
function endsToolPress(event: ToolPointer, pinching: boolean): boolean {
  return isFinger(event.pointerType) && pinching;
}

/** Whether a move is a hover the tool wants to follow: a mouse or a pen in the air with no button held, not a finger (it has no hover). */
function isHover(event: Pick<PointerEvent, 'pointerType' | 'buttons'>): boolean {
  return event.pointerType !== 'touch' && event.buttons === 0;
}

/** What a view's tool route reads: the view (and the comparison's mirror pane), its zoom, whether the tool is on, and who hears it. */
interface ToolRouteEnv {
  view: Readonly<Ref<HTMLElement | null>>;
  mirror?: Readonly<Ref<HTMLElement | null>> | undefined;
  zoom: Pick<ZoomState, 'armed' | 'touch' | 'toImage'>;
  on: () => boolean;
  tell: (phase: ToolPhase, event: PointerEvent) => void;
}

/** A view's pointer handlers for the owner's tool, and where an event lands in the frame. */
interface ToolRoute {
  /** `pointerdown`, after the view's touch handler (`useTouchStage`) has seen it, so a pinch is known. */
  down: (event: PointerEvent) => void;
  /** `pointermove`: a mouse's hover, for the tool's ring. */
  move: (event: PointerEvent) => void;
  /** `pointerleave`: the ring goes. */
  leave: (event: PointerEvent) => void;
  /** The frame's pixel under a mouse event (`undefined` before the picture is placed); outside the frame it lies past its edges. */
  toImage: (event: MouseEvent) => Point | undefined;
}

/**
 * Hands the left button of a mouse and a single finger of a view to the owner's tool while `on()` (the stage's, and any form that
 * puts `useZoom` on a view of its own, as the phone's preview does): the zoom keeps the middle button, Space-drag, the wheel and
 * two fingers. A press on a button of the view (a chevron, «Назад») is the button's, never the tool's.
 */
export function toolRoute(env: ToolRouteEnv): ToolRoute {
  return {
    down: (event) => {
      if (!env.on() || onButton(event)) {
        return;
      }
      const pinching = env.zoom.touch.pinching.value;
      if (ownsPress(event, env.zoom.armed.value, pinching)) {
        env.tell('down', event);
      } else if (endsToolPress(event, pinching)) {
        env.tell('cancel', event);
      }
    },
    move: (event) => {
      if (env.on() && isHover(event)) {
        env.tell('hover', event);
      }
    },
    leave: (event) => {
      if (env.on()) {
        env.tell('leave', event);
      }
    },
    toImage: (event) => env.zoom.toImage(pointIn(env.view.value, env.mirror?.value ?? null, event)),
  };
}
