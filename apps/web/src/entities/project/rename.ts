import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { ActEnded, recordAct, swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { projectRefusalReason } from './refusal.ts';

import type { Project } from '@onart/contracts';

const words = () => w().web.entities.project.acts;

/**
 * `projects.rename` for the name fields (the row and the gallery toolbar): `(project, name)` stores the
 * name and refetches the projects, resolving `true`. A name another project has is a toast «Така назва вже є», any other
 * failure «Не перейменовано»; both resolve `false`, so the field keeps the text and the focus. No toast on success: the new
 * name in place is the feedback; the rename is a row of the action history (a flip swaps: it reads the name that stands and writes the
 * other). Call it in `setup`.
 */
export function useRenameProject(): (project: Project, name: string) => Promise<boolean> {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const refresh = (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: orpc.projects.key() });

  /** The name the project has now; a project that is gone ends the row. */
  async function nameNow(project: Project): Promise<string> {
    const found = (await client.projects.list()).find((one) => one.id === project.id);
    if (found === undefined) {
      throw new ActEnded();
    }
    return found.name;
  }

  return async (project, name) => {
    try {
      await client.projects.rename({ id: project.id, name });
    } catch (error) {
      const taken = projectRefusalReason(error) === 'name-taken';
      showToast({ text: taken ? w().common.nameTaken : words().renameFailed, failed: !taken });
      return false;
    }
    await refresh();
    if (name !== project.name) {
      recordAct({
        label: words().renamed(name),
        mark: 'rename',
        ...swapFlips(project.name, {
          read: () => nameNow(project),
          write: async (value) => {
            await client.projects.rename({ id: project.id, name: value });
            await refresh();
          },
        }),
      });
    }
    return true;
  };
}
