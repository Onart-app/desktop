import { onBeforeUnmount, onMounted } from 'vue';

import { openTarget, useFrameStore } from '../../entities/frame/index.ts';
import {
  dragIsLive,
  holdBookmarkKey,
  isEditable,
  isEnter,
  isEscape,
  isSpace,
  isTab,
  shortcutOf,
} from '../../shared/lib/index.ts';
import { circleTakesKey } from '../../shared/ui/index.ts';
import { isNonActionKey, previewKeyOf, spaceReleaseKey } from './preview-keys.ts';
import { isSpaceKey, maskKeyOf } from './mask-keys.ts';
import { keyRunTable } from './preview-key-run.ts';

import type { OpenTarget } from '../../entities/frame/index.ts';
import type { MaskKey } from './mask-keys.ts';
import type { KeyRunHandlers } from './preview-key-run.ts';
import type { ActionKey, PreviewKey } from './preview-keys.ts';
import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';

/** What the keys ask of the desktop stage. */
interface KeyStage {
  /** Not at fit: Space arms a pan instead of closing. */
  readonly zoomed: boolean;
  /** Space is held while zoomed. */
  readonly armed: boolean;
  /** A drag is on: the pan or the curtain's border. */
  readonly dragging: boolean;
  /** Space went down while zoomed. */
  hold: () => void;
  /** Space went up: disarms and tells whether a drag moved the picture meanwhile. */
  release: () => boolean;
  command: (command: 'in' | 'out' | 'fit' | 'actual') => void;
}

/** What the keys read of the viewer and call. */
export interface PreviewKeysSource {
  /** The open frame; null while the viewer is closed (Space then opens the gallery's frame). */
  frameId: () => FrameId | null;
  box: Readonly<Ref<HTMLElement | null>>;
  stage: Readonly<Ref<KeyStage | null>>;
  phone: Readonly<Ref<boolean>>;
  comparing: Readonly<Ref<boolean>>;
  hasPrevious: () => boolean;
  hasNext: () => boolean;
  /** A version lies on that side of the open frame in its card's history. */
  hasVersion: (direction: -1 | 1) => boolean;
  /** A menu or a question is open and has its own keys (arrows, Esc closes it only). */
  blocked: () => boolean;
  /** Keeps Tab inside the dialog. */
  trapTab: (event: KeyboardEvent) => void;
  /** Runs an action key (the table of `useFrameDo`). */
  runAction: (key: ActionKey) => void;
  /** Asks for a frame, or the comparison of two. */
  show: (target: OpenTarget) => void;
  /** What the keys that are not actions do, but the zoom and the Space hold, which the stage answers. */
  run: Omit<KeyRunHandlers, 'zoom' | 'hold' | 'comparing'>;
  /** The area mode: while it is on its keys come first, and the frame's keys, the arrows and Space rest. */
  area: {
    on: () => boolean;
    run: (key: MaskKey) => void;
  };
}

/** The layers drawn above the preview that keep their own keys: a menu, a popover, a question, the settings window. */
const OTHER_LAYER = '[role="menu"], [role="dialog"], [role="alertdialog"], [data-settings-modal]';

/**
 * A key aimed at something that is not the preview's: inside another layer (the queue popover, a menu, a question, the
 * settings window — the preview listens in the capture phase, before they stop the key, so Esc in a popover must not close
 * the preview too), or Space and Enter on a control outside the dialog, such as a top-bar button, which they press. Every
 * other key stays the preview's, so the arrows work again once the settings close and focus is back on the gear.
 */
function isForElse(event: KeyboardEvent, box: HTMLElement | null): boolean {
  // the settings window opens over the viewer (`?frame=` stays): while it is drawn no key is the viewer's, wherever focus is
  // …and Delete on a focused circle that removes itself (a version, the work cell) is the circle's: the innermost thing takes the key
  if (document.querySelector('[data-settings-modal]') !== null || circleTakesKey(event)) {
    return true;
  }
  const target = event.target;
  if (!(target instanceof Element)) {
    return false;
  }
  const layer = target.closest(OTHER_LAYER);
  if (layer !== null && layer !== box) {
    return true;
  }
  const outside = box !== null && !box.contains(target) && target !== document.body;
  return outside && (isSpace(event) || isEnter(event));
}

/** A handler has prevented the event (read afresh: it was free when the key came in). */
const isTaken = (event: Event): boolean => event.defaultPrevented;

function hasSelection(): boolean {
  return (window.getSelection()?.toString() ?? '') !== '';
}

/** A Space press with no modifier, not a repeat. */
const isBareSpace = (event: KeyboardEvent): boolean =>
  isSpace(event) &&
  !event.repeat &&
  !event.ctrlKey &&
  !event.altKey &&
  !event.metaKey &&
  !event.shiftKey;

/**
 * Space on the gallery's target frame opens it: the tile under the pointer, else the selection (`targets()`); exactly two
 * selected frames open the comparison (`openTarget`).
 */
function onClosedKey(
  event: KeyboardEvent,
  box: HTMLElement | null,
  target: OpenTarget | undefined,
  show: (target: OpenTarget) => void,
): void {
  if (
    isBareSpace(event) &&
    !isEditable(event.target) &&
    !isForElse(event, box) &&
    target !== undefined
  ) {
    event.preventDefault();
    event.stopPropagation();
    show(target);
  }
}

/**
 * The Space hold: zoomed, it arms a pan (a tap is told from a hold by when the Space went down); on the phone it is a plain close.
 * Space going up after it armed a pan is a tap (quick, no drag) that switches «На всю область», or a hold or a drag that does not;
 * the stage disarms the pan itself when the window loses focus with Space down, for the keyup will never come.
 */
function useSpaceHold(
  stage: Readonly<Ref<KeyStage | null>>,
  phone: Readonly<Ref<boolean>>,
  dismiss: () => void,
  runKey: (key: PreviewKey) => void,
) {
  /** When the Space that armed a pan went down (`performance.now()`), for the release to tell a tap from a hold. */
  let holdAt = 0;

  function hold(): void {
    if (phone.value) {
      dismiss();
    } else if (stage.value !== null) {
      if (!stage.value.armed) {
        holdAt = performance.now();
      }
      stage.value.hold();
    }
  }

  function onKeyup(event: KeyboardEvent): void {
    if (!isSpaceKey(event) || stage.value?.armed !== true) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const key = spaceReleaseKey(performance.now() - holdAt, stage.value.release());
    if (key !== null) {
      runKey(key);
    }
  }

  return { hold, onKeyup };
}

/**
 * Ctrl+F belongs to the gallery's search, which stands behind the open viewer (`open`): there it is a dead key, heard on the window in the
 * capture phase so the gallery never opens its field behind the picture (the browser's own find stays shut too). Call it in `setup`.
 */
function useDeadSearchKey(open: () => boolean): void {
  function onKeydown(event: KeyboardEvent): void {
    if (open() && !event.defaultPrevented && shortcutOf(event, 'gallery') === 'gallery.search') {
      event.preventDefault();
      event.stopPropagation();
    }
  }
  onMounted(() => {
    window.addEventListener('keydown', onKeydown, true);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown, true);
  });
}

/** Esc pressed in a field of the crop tool's bar: it steps the tool back (shuts the sizes) though a field keeps its other keys. */
function escapesCropBar(event: KeyboardEvent): boolean {
  return (
    isEscape(event) &&
    event.target instanceof Element &&
    event.target.closest('[data-crop-bar]') !== null
  );
}

/**
 * The keys of the viewer, heard on the window in the capture phase before the page's own handlers (so the gallery never reacts twice):
 * the table of `preview-keys.ts` says which key a press is, `run` and `runAction` what it does. A closed viewer hears Space only.
 */
export function usePreviewKeys(source: PreviewKeysSource) {
  const { box, stage, phone, comparing } = source;
  const frames = useFrameStore();
  useDeadSearchKey(() => source.frameId() !== null);
  const space = useSpaceHold(stage, phone, source.run.dismiss, runKey);
  const nonAction = keyRunTable({
    ...source.run,
    comparing: () => comparing.value,
    zoom: (command) => stage.value?.command(command),
    hold: space.hold,
  });

  function runKey(key: PreviewKey): void {
    if (isNonActionKey(key)) {
      nonAction[key]();
    } else if (!comparing.value) {
      // a comparison has no «open frame»: the keys that act on one are taken and do nothing, as the right-click menu does
      source.runAction(key);
    }
  }

  /** The keys of the open preview (`preview-keys.ts`); what each does is told by `runKey`. */
  function onOpenKey(event: KeyboardEvent): void {
    if (isTab(event)) {
      source.trapTab(event);
      return;
    }
    const typing = isEditable(event.target);
    const onButton = event.target instanceof HTMLButtonElement;
    const mask = source.area.on()
      ? maskKeyOf(event, { typing: typing && !escapesCropBar(event), onButton })
      : null;
    if (mask !== null) {
      // the strokes take Ctrl+Z before the action history, and Esc leaves the mode before it closes the viewer
      event.preventDefault();
      source.area.run(mask);
      return;
    }
    const key = previewKeyOf(event, {
      typing,
      onButton,
      area: source.area.on(),
      selection: hasSelection(),
      hasPrevious: source.hasPrevious(),
      hasNext: source.hasNext(),
      hasPreviousVersion: source.hasVersion(-1),
      hasNextVersion: source.hasVersion(1),
      zoomed: !phone.value && stage.value?.zoomed === true,
      phone: phone.value,
      comparing: comparing.value,
    });
    if (key === null) {
      return;
    }
    event.preventDefault();
    runKey(key);
  }

  function onKeydown(event: KeyboardEvent): void {
    // an open menu or question has its own keys; so has a drag on the stage: its Esc puts the picture or the border back and
    // never closes the viewer (the drag's `trackPress` listens on the window after this handler, so it hears Esc when this stands down)
    if (
      event.defaultPrevented ||
      source.blocked() ||
      (isEscape(event) && (dragIsLive() || stage.value?.dragging === true)) ||
      (source.frameId() !== null && isForElse(event, box.value))
    ) {
      holdBookmarkKey(event); // Ctrl+D under a menu or a question is still the studio's
      return;
    }
    if (source.frameId() === null) {
      onClosedKey(event, box.value, openTarget(frames.targets(), frames.order), source.show);
    } else {
      onOpenKey(event);
      if (isTaken(event)) {
        // taken: the page behind (the gallery's own keys) must not act on it too
        event.stopPropagation();
      }
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeydown, true);
    window.addEventListener('keyup', space.onKeyup, true);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown, true);
    window.removeEventListener('keyup', space.onKeyup, true);
  });
}
