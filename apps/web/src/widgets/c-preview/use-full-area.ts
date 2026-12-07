import { computed, nextTick, ref, watch } from 'vue';

import { loadFullArea, saveFullArea } from './preview-layout.ts';

import type { Ref } from 'vue';

/** How long the dialog takes to grow to the whole area and back, in ms (the `base` duration token). */
const GROW_MS = 150;

/** The dialog's rect and corner radius, taken before a view switch. */
interface BoxLook {
  rect: DOMRect;
  radius: string;
}

/** What the full-area switch asks of the stage: to fit the picture again. */
interface Fittable {
  command: (command: 'fit') => void;
}

/** What the full-area switch reads of the viewer. */
export interface FullAreaSource {
  /** The phone never has the switch: its dialog is already the whole screen. */
  phone: Readonly<Ref<boolean>>;
  /** The dialog's element, grown and shrunk by the switch. */
  box: Readonly<Ref<HTMLElement | null>>;
  /** The desktop stage, fitted again once the side panel is back. */
  stage: Readonly<Ref<Fittable | null>>;
}

/** Where the dialog is now, or undefined while it is not drawn. */
function boxLook(element: HTMLElement | null): BoxLook | undefined {
  return element === null
    ? undefined
    : {
        rect: element.getBoundingClientRect(),
        radius: getComputedStyle(element).borderTopLeftRadius,
      };
}

/**
 * The switch grows or shrinks the dialog from its old rect to its new one (a FLIP by layout, so nothing is stretched),
 * and «Назад» and the view switch visibly travel to their corners instead of jumping when the dialog is narrower
 * than the viewport. Nothing moves under reduced motion or where the two rects are the same.
 */
function growFrom(element: HTMLElement | null, first: BoxLook | undefined): void {
  const last = boxLook(element);
  if (
    first === undefined ||
    element === null ||
    last === undefined ||
    typeof element.animate !== 'function' ||
    (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ||
    (Math.abs(first.rect.width - last.rect.width) < 1 &&
      Math.abs(first.rect.height - last.rect.height) < 1)
  ) {
    return;
  }
  const keyframe = ({ rect, radius }: BoxLook): Keyframe => ({
    width: `${String(rect.width)}px`,
    height: `${String(rect.height)}px`,
    maxWidth: `${String(rect.width)}px`,
    flexShrink: '0',
    borderRadius: radius,
  });
  element.animate([keyframe(first), keyframe(last)], { duration: GROW_MS, easing: 'ease-out' });
}

/**
 * «На всю область»: the side panel is hidden and the stage fills the dialog; remembered in this browser, never the phone's.
 * `full` is the choice, `fullArea` what is drawn (the choice off the phone), `setFull` changes and remembers it. The dialog grows
 * to the new box (`growFrom`), and leaving the mode fits the picture again, whatever the zoom was: the stage is narrower.
 * `lend` is the view a mode takes for as long as it is on (the area mode): `enter` shows «На всю область» and `restore` gives back the view
 * there was, the side panel included; neither is remembered in the browser, so the user's own choice stays what he made.
 */
export function useFullArea({ phone, box, stage }: FullAreaSource) {
  const full = ref(loadFullArea());
  const fullArea = computed(() => full.value && !phone.value);

  /** Shows `on`; `remember` keeps it for the next visit (the user's own choice does, a mode's loan does not). */
  function show(on: boolean, remember: boolean): void {
    const leaving = full.value && !on;
    full.value = on;
    if (remember) {
      saveFullArea(on);
    }
    if (leaving) {
      void nextTick().then(() => stage.value?.command('fit'));
    }
  }

  function setFull(on: boolean): void {
    show(on, true);
  }

  /** The view before the loan, or `null` while none is out. */
  let before: boolean | null = null;
  const lend = {
    enter: (): void => {
      before ??= full.value;
      show(true, false);
    },
    restore: (): void => {
      if (before !== null) {
        show(before, false);
        before = null;
      }
    },
  };

  // the first rect is taken before the DOM follows the switch, the animation starts once it has
  watch(
    fullArea,
    () => {
      const first = boxLook(box.value);
      void nextTick().then(() => {
        growFrom(box.value, first);
      });
    },
    { flush: 'pre' },
  );

  return { full, fullArea, setFull, lend };
}
