import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';
import { nextTick } from 'vue';

import { useSettingActs, useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { refusalOf } from './refusal.ts';

import type { FoldersContext } from './folders-context.ts';
import type { FolderKey } from './folders-view.ts';
import type { FolderRefusal } from './refusal.ts';
import type { PathsSettingsPatch } from '@onart/contracts';

/**
 * The calls every action of the «Теки» section makes: one `settings.set` for one folder, the refetch a
 * refusal asks for, and the focus moves after a state that removes the button the user pressed.
 */
export function useFolderCalls(ctx: FoldersContext) {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const settings = useSettingActs();

  /** Refetches what a refusal says is stale. */
  function refetchFor(refusal: FolderRefusal): void {
    if (refusal.refetch === 'status') {
      void queryClient.invalidateQueries({ queryKey: orpc.gallery.status.key() });
      void queryClient.invalidateQueries({ queryKey: orpc.folders.status.key() });
    } else if (refusal.refetch === 'queue') {
      void queryClient.invalidateQueries({ queryKey: orpc.system.status.key() });
    }
  }

  /**
   * Sends one `settings.set` for one folder; true when it went through, else the refusal is under the row. Every folder says the
   * change in the toast «Теку змінено», whose «Скасувати» is the row's undo (no row of its own is added to the history).
   */
  async function setPath(key: FolderKey, text: string): Promise<boolean> {
    // the Onart folder is two settings: the models folder and the engines' root, each below the new folder
    const places = key === 'root' ? ctx.placeRoot(text) : undefined;
    if (key === 'root' && places === undefined) {
      return false;
    }
    const patch: PathsSettingsPatch = places ?? { [key]: text };
    try {
      const { answer, flips } = await settings.send({ paths: patch }, { absent: '' });
      if (flips !== null) {
        showToast({ text: w().common.folderChanged, mark: 'folder' as const, ...flips });
      }
      ctx.refusals[key] = null;
      // «Рушій» names the engines' root, `paths.engine` ComfyUI's home inside it: the row's text is the root, which the settings'
      // refetch brings when it moved (the draft follows `configured`)
      const stored = key === 'root' ? text : (answer.paths[key] ?? '');
      ctx.drafts[key] = key === 'engine' && stored !== '' ? ctx.configured(key) : stored;
      return true;
    } catch (error) {
      const refusal = refusalOf(error, text);
      ctx.refusals[key] = refusal.text;
      refetchFor(refusal);
      return false;
    }
  }

  /** Puts the focus on the primary button of the folder choice («Перенести»), else on the other one while the queue holds it. */
  async function focusChoice(): Promise<void> {
    await nextTick();
    const buttons = ctx.root()?.querySelectorAll<HTMLElement>('[data-folder-choice] button') ?? [];
    [...buttons]
      .reverse()
      .find((button) => !(button as HTMLButtonElement).disabled)
      ?.focus();
  }

  /** Puts the focus back in a folder's field after its choice went away. */
  async function focusField(key: FolderKey): Promise<void> {
    await nextTick();
    ctx.root()?.querySelector<HTMLElement>(`[data-folder-field="${key}"] input`)?.focus();
  }

  return { setPath, refetchFor, focusChoice, focusField };
}

/** What the calls above return. */
export type FolderCalls = ReturnType<typeof useFolderCalls>;
