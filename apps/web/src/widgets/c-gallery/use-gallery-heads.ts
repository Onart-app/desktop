import { w } from '../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { canCopyText } from '../../shared/lib/index.ts';
import { copyWithToast } from '../../shared/ui/index.ts';

import type { ImportSummary, TurnSummary } from '@onart/contracts';
import type { Ref } from 'vue';
import type { MenuEntry } from '../../shared/ui/index.ts';
import type { GallerySection } from './sections.ts';

/** The menu of a request's head: its one row. */
const headEntries = (): MenuEntry[] => [
  { value: 'copy-prompt', label: w().common.copyPrompt, icon: 'copy' },
];

/**
 * What a group's head does in the grouped gallery: a press selects the request (every finished frame of the group), and a right click on
 * a request's head opens a menu with «Копіювати промт». An upload's head has no prompt, so no menu. Call it in `setup`.
 */
export function useGalleryHeads(sections: Readonly<Ref<readonly GallerySection[]>>) {
  const store = useFrameStore();
  const menuOpen = ref(false);
  const menuPoint = ref({ x: 0, y: 0 });
  const prompt = ref('');

  /** Selects the finished frames of the group `head` belongs to. */
  function select(head: TurnSummary | ImportSummary): void {
    const section = sections.value.find((one) => one.turn === head || one.upload === head);
    const ids = (section?.entries ?? []).flatMap((entry) =>
      entry.kind === 'frame' ? [entry.id] : [],
    );
    if (ids.length > 0) {
      store.select(ids);
    }
  }

  /** Opens the menu of a request's head at the pointer. */
  function ask(head: TurnSummary | ImportSummary, at: { x: number; y: number }): void {
    // a page with no clipboard has nothing to offer in this menu
    if (head.kind !== 'generate' || !canCopyText()) {
      return;
    }
    prompt.value = head.prompt;
    menuPoint.value = at;
    menuOpen.value = true;
  }

  /** A row of the head's menu was picked. */
  function onAction(): void {
    void copyWithToast(prompt.value, w().common.promptCopied);
  }

  return {
    menuOpen,
    menuPoint,
    menuEntries: computed(headEntries),
    select,
    ask,
    onAction,
  };
}
