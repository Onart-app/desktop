import { onBeforeUnmount, onMounted } from 'vue';

import { belongsTo, dragIsLive, takeInnerEscape } from '../../shared/lib/index.ts';

import type { Ref } from 'vue';

/** What an open section does with a key: true when it took the press (and called `preventDefault`). */
export type SectionKeyHandler = (event: KeyboardEvent) => boolean;

const handlers = new Set<SectionKeyHandler>();
/** The Esc steps of the mounted sections (`useSectionEscape`): what the phone's «Назад» asks. */
const escapeSteps = new Set<SectionKeyHandler>();

/**
 * A section's widget calls this once in `setup`: while it is mounted, the settings window offers it a key pressed with focus
 * OUTSIDE the window (fallen to the body) before it treats the key as its own. Without it the result would depend on which
 * window listener was added first: the window's guard is added when the window opens, the widget's when its section is shown.
 */
export function useSectionKey(handler: SectionKeyHandler): void {
  onMounted(() => {
    handlers.add(handler);
  });
  onBeforeUnmount(() => {
    handlers.delete(handler);
  });
}

/** The window's guard calls this first for a key with focus outside it: true when a mounted section took the key. */
export function offerSectionKey(event: KeyboardEvent): boolean {
  return [...handlers].some((handler) => handler(event));
}

/**
 * The phone's «Назад» asks this first: it steps back as an Esc would, the innermost page first (a model's settings, then the model's page), and says whether a mounted section took it;
 * false leaves the step to the window (the section to the list).
 */
export function stepSectionBack(): boolean {
  const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  return [...escapeSteps].some((step) => step(event));
}

/**
 * The Esc of a catalog section whose page or card replaces the list (`step`: on a free Esc it steps back and says whether it took the key; a viewer in the page's layer is asked first, by
 * `step` itself): a key heard on the window in the capture phase, or offered by the window's guard for a key that fell to the body, is the section's when focus is outside the section's own
 * box (`root`; a press on the card's text or on blank space). A key inside the box is left to `onBoxEscape` (the root's `@keydown.esc`), after the fields have had their own Esc (a draft reverts first).
 * An inner page of the open page (`useInnerEscape`) is asked first. Call it once in `setup`.
 */
export function useSectionEscape(
  root: Readonly<Ref<HTMLElement | null>>,
  sectionStep: SectionKeyHandler,
) {
  // an inner page of the open page (a model's settings) takes the key before the page does
  const step: SectionKeyHandler = (event) => takeInnerEscape(event) || sectionStep(event);
  function onEscape(event: KeyboardEvent): boolean {
    const inside = event.target instanceof Node && root.value?.contains(event.target) === true;
    // a drag's own Esc ends only the drag
    return !inside && !dragIsLive() && belongsTo(event.target, root.value) && step(event);
  }
  // the window's guard offers this section the keys that fall to the body, so the result does not hang on which listener was added first
  useSectionKey(onEscape);
  onMounted(() => {
    escapeSteps.add(step);
  });
  onBeforeUnmount(() => {
    escapeSteps.delete(step);
  });
  const onWindowKey = (event: KeyboardEvent): void => {
    onEscape(event);
  };
  onMounted(() => {
    window.addEventListener('keydown', onWindowKey, true);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onWindowKey, true);
  });
  return {
    /** The root's `@keydown.esc`: a key inside the box, after the fields. */
    onBoxEscape(event: KeyboardEvent): void {
      step(event);
    },
  };
}
