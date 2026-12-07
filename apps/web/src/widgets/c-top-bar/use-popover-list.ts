import { ref } from 'vue';

import { useBackendLost } from '../../shared/api/index.ts';

/**
 * What the bar's list popovers (the queue's, the downloads') share: whether the event stream is lost (their rows may be stale, so
 * nothing on them acts), the refs of the panel and of its `c-popover`, and the rows the keys walk (`rowSelector` names them inside the
 * panel). Call it in `setup`.
 */
export function usePopoverList(rowSelector: string) {
  const frozen = useBackendLost();
  const root = ref<HTMLElement | null>(null);
  const popover = ref<{ dismiss: () => void } | null>(null);

  /** The rows of the panel, in document order. */
  function rowElements(): HTMLElement[] {
    return [...(root.value?.querySelectorAll<HTMLElement>(rowSelector) ?? [])];
  }

  return { frozen, root, popover, rowElements };
}
