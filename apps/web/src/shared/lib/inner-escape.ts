import { onBeforeUnmount, onMounted } from 'vue';

/** What an inner step does with an Esc: true when it took the key (and called `preventDefault`). */
export type InnerEscapeStep = (event: KeyboardEvent) => boolean;

const steps: InnerEscapeStep[] = [];

/**
 * A page inside a section's page (a model's settings sub-page) calls this once in `setup`: while it is mounted its `step` is offered every
 * Esc the section would take, and it goes first, so the key leaves the inner page before the page that holds it. The last one mounted is asked first.
 */
export function useInnerEscape(step: InnerEscapeStep): void {
  onMounted(() => {
    steps.push(step);
  });
  onBeforeUnmount(() => {
    const at = steps.indexOf(step);
    if (at >= 0) {
      steps.splice(at, 1);
    }
  });
}

/** The section's Esc asks this first: true when an inner page took the key. */
export function takeInnerEscape(event: KeyboardEvent): boolean {
  return [...steps].reverse().some((step) => step(event));
}
