import { onBeforeUnmount, ref, watch } from 'vue';

import type { Ref } from 'vue';

/** The attribute of the panel's workspace part (its mark and name): the one part of the head whose width changes with its content. */
const CONTENT = '[data-head-content]';

/** The natural width of the workspace part: from its first item's left edge to its last item's right edge (the part itself may be stretched). */
function contentWidth(panel: HTMLElement): number {
  const first = panel.querySelector(CONTENT)?.firstElementChild;
  const last = panel.querySelector(CONTENT)?.lastElementChild;
  return first === null || first === undefined || last === null || last === undefined
    ? 0
    : last.getBoundingClientRect().right - first.getBoundingClientRect().left;
}

/**
 * The width of the folded projects panel's head row, which is as wide as its content (the workspace's name decides): `null` until it
 * was measured while folded. The gallery's top line leaves exactly this room at its start. `panel` is the panel's element; `folded` is
 * whether it stands as the head row alone; `name` is the workspace's name, whose change remeasures. Open (a tablet's panel hangs over
 * the top line, which keeps the inset), the panel is wider than its head, so the width follows the workspace part's own growth or
 * shrink from the last folded measure: a rename while the panel hangs open moves the inset at once, not at the next fold.
 */
export function useFoldedHeadWidth(
  panel: Readonly<Ref<HTMLElement | null>>,
  folded: Readonly<Ref<boolean>>,
  name: Readonly<Ref<string | undefined>>,
): Readonly<Ref<number | null>> {
  const width = ref<number | null>(null);
  /** The folded width and the workspace part's width measured with it. */
  let base: { width: number; content: number } | undefined;
  let observer: ResizeObserver | undefined;

  function read(): void {
    const el = panel.value;
    if (el === null) {
      return;
    }
    const content = contentWidth(el);
    if (folded.value) {
      // an element with no layout (a test's page) leaves the stylesheet's room in force
      if (el.offsetWidth > 0) {
        base = { width: el.offsetWidth, content };
        width.value = base.width;
      }
    } else if (base !== undefined && content > 0) {
      width.value = Math.max(0, base.width + content - base.content);
    }
  }

  watch(
    [panel, folded, name],
    ([el]) => {
      observer?.disconnect();
      observer = undefined;
      if (el === null) {
        return;
      }
      read();
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(read);
        observer.observe(el);
        // open, the panel's own box does not follow its head: the workspace part's items do
        const items = el.querySelector(CONTENT)?.children ?? [];
        for (const item of items) {
          observer.observe(item);
        }
      }
    },
    { immediate: true, flush: 'post' },
  );
  onBeforeUnmount(() => {
    observer?.disconnect();
  });
  return width;
}
