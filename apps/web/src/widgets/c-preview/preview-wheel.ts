/** What the open preview does with a wheel event (`wheelRoute`). */
export type WheelRoute =
  /** The browser scrolls it: the info panel's or a menu's own scroll box, the settings window, or the light viewer of a reference (it takes its wheel itself). */
  | 'leave'
  /** Taken for the stage, the desktop's or the phone's (a mouse in a narrow window): Ctrl zooms at the cursor, else it pans. */
  | 'stage'
  /** Taken and dropped: it must reach neither the gallery behind nor the browser's page zoom. */
  | 'block';

/** Scroll boxes inside the preview or its teleported layers that keep their own wheel (without Ctrl). */
const OWN_SCROLL =
  '.c-preview-side__scroll, .c-preview-phone__body, .c-ref-circles_square, [role="menu"]';

/** The picture areas that take the wheel: any `c-image-stage` (picture and footer; it carries `data-zoom-stage`) and the phone form's stage. */
const STAGE = '[data-zoom-stage], .c-preview-phone__stage';

/**
 * Where a wheel event goes while the preview is open (nothing scrolls the gallery behind). The preview
 * listens on the window in the capture phase, because the right-click menu and the delete question are teleported
 * out of this element. A scroll box of the preview (the info panel, the phone's sheet) and an open menu keep their wheel,
 * but never with Ctrl (that is the browser's page zoom); anything over a stage goes to it (the phone's zoom is the
 * desktop's, so a mouse in a narrow window pans and zooms it too); everything else is blocked.
 */
export function wheelRoute(target: EventTarget | null, ctrlKey: boolean): WheelRoute {
  const element = target instanceof Element ? target : null;
  if (element?.closest('[data-settings-modal]') != null) {
    return 'leave';
  }
  if (!ctrlKey && element?.closest(OWN_SCROLL) != null) {
    return 'leave';
  }
  return element?.closest(STAGE) != null ? 'stage' : 'block';
}
