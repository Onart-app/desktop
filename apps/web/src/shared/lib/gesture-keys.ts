import { isEnter } from './control-keys.ts';

/**
 * The pointer gestures of the studio that a modifier turns on: each is a row of `SHORTCUTS` (flagged `gesture`, the «Клавіші» window lists
 * it), and the function here is the one place that reads the modifier for it. A handler calls the function; the lint refuses
 * `ctrlKey`, `shiftKey`, `altKey` and `metaKey` read anywhere else but the files that hear the keyboard (skill add-shortcut).
 */

/** The part of a pointer press the area mode's modifier gestures read. */
type PressMods = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Ctrl (Cmd) held alone: the press of the pointer gestures `mask.size` and `preview.version-compare`. */
function ctrlAlone(event: PressMods): boolean {
  return (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
}

/** Whether a press is `mask.size`: Ctrl (Cmd) alone, and the drag that follows sets the brush's size. */
export function sizesBrush(event: PressMods): boolean {
  return ctrlAlone(event);
}

/** Whether a click on a version of the history is `preview.version-compare`: Ctrl (Cmd) alone, and the viewer compares it with the version on screen. */
export function comparesVersion(event: PressMods): boolean {
  return ctrlAlone(event);
}

/** Whether a press is `mask.line`: Shift alone, and the stroke runs straight from where the last one ended. */
export function drawsLine(event: PressMods): boolean {
  return event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** Whether a click on a tile is `gallery.select-toggle`: Ctrl (Cmd) held, the frame joins the selection or leaves it. */
export function togglesSelection(event: Pick<MouseEvent, 'ctrlKey' | 'metaKey'>): boolean {
  return event.ctrlKey || event.metaKey;
}

/** Whether a click on a tile is `gallery.select-range`: Shift held, the selection runs from the last frame clicked to this one. */
export function extendsSelection(event: Pick<MouseEvent, 'shiftKey'>): boolean {
  return event.shiftKey;
}

/** Whether a wheel turn is `preview.wheel-zoom`: Ctrl held (the browser's own pinch says it too), the picture zooms at the pointer instead of moving. */
export function zoomsByWheel(event: Pick<WheelEvent, 'ctrlKey'>): boolean {
  return event.ctrlKey;
}

/** Whether a wheel turn is `preview.wheel-sideways`: Shift held, a vertical turn moves the picture along x. */
export function scrollsSideways(event: Pick<WheelEvent, 'shiftKey'>): boolean {
  return event.shiftKey;
}

/** Whether a wheel turn is `memory.all-processes`: Shift held over the card's table, which scrolls down instead of the browser's sideways turn. */
export function scrollsTableDown(event: Pick<WheelEvent, 'shiftKey'>): boolean {
  return event.shiftKey;
}

/** Whether a wheel turn is `preview.wheel-scale`: Alt held, in the crop tool the picture scales under the frame instead of the view moving. */
export function scalesByWheel(event: Pick<WheelEvent, 'altKey' | 'ctrlKey'>): boolean {
  return event.altKey && !event.ctrlKey;
}

/** Whether an arrow, a wheel turn or a drag on a slider is `generate.slider-coarse`: Shift held, ten steps at a time. */
export function stepsCoarsely(event: Pick<MouseEvent, 'shiftKey'>): boolean {
  return event.shiftKey;
}

/** Whether a drag of the crop's frame is `preview.crop-ratio`: Shift held, the frame keeps its proportions. */
export function keepsCropRatio(event: Pick<MouseEvent, 'shiftKey'>): boolean {
  return event.shiftKey;
}

/** Whether a press in the comment's field is `preview.comment-save`: Enter with Ctrl (Cmd) held. */
export function savesComment(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey'>): boolean {
  return isEnter(event) && (event.ctrlKey || event.metaKey);
}
