import { showToast } from '../../shared/ui/index.ts';
import { useDraftStore } from './draft-store.ts';
import { w } from '../../shared/i18n/index.ts';

import type { LoraSetting } from './profiles.ts';

/**
 * The one answer to taking an attached item off the draft (a reference, a LoRA, a style): «Прибрано: <what>» with «Скасувати», which
 * puts it back as it was. `undo` and `redo` are the item's own flips.
 */
export function announceRemoved(label: string, undo: () => void, redo: () => void): void {
  showToast({ text: w().web.features.compose.removed(label), mark: 'detach', undo, redo });
}

/** `item` back in the list at place `index` (clamped to the list); a LoRA that is already there stays as it is. */
function insertLoraAt(
  list: readonly LoraSetting[],
  item: LoraSetting,
  index: number,
): LoraSetting[] {
  if (list.some((lora) => lora.name === item.name)) {
    return [...list];
  }
  const next = [...list];
  next.splice(Math.min(Math.max(index, 0), next.length), 0, item);
  return next;
}

/**
 * The removals of the panel's attached items that are not references: each runs at once and offers «Скасувати» through
 * {@link announceRemoved}. A LoRA comes back at its place with the strength it had; the style comes back whole.
 */
export function useRemovals() {
  const draft = useDraftStore();

  /** Takes the LoRA `name` off; `label` is how its chip read. */
  function removeLora(name: string, label: string): void {
    const index = draft.loras.findIndex((lora) => lora.name === name);
    const item = draft.loras[index];
    if (item === undefined) {
      return;
    }
    const take = (): void => {
      draft.loras = draft.loras.filter((lora) => lora.name !== name);
    };
    take();
    announceRemoved(
      label,
      () => {
        draft.loras = insertLoraAt(draft.loras, item, index);
      },
      take,
    );
  }

  /** Takes the style chip off; `label` is the name the chip showed. */
  function removeStyle(label: string): void {
    const style = draft.style;
    if (style === '') {
      return;
    }
    draft.style = '';
    announceRemoved(
      label,
      () => {
        draft.style = style;
      },
      () => {
        draft.style = '';
      },
    );
  }

  return { removeLora, removeStyle };
}
