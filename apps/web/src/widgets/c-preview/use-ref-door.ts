import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { useOpenInProject } from '../../features/frame-actions/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { Frame, FrameId } from '@onart/contracts';

/**
 * The door from a reference to its project: `view` opens the picked reference in the viewer as it did, and when that frame belongs to
 * another project than the open frame, a toast offers «Показати» (the reference in its own project, `useOpenInProject`). A frame that
 * cannot be read says nothing here: the viewer shows its own failure. Call it in `setup`.
 */
export function useRefDoor(
  frame: () => Frame | undefined,
  view: (ids: FrameId[], index: number) => void,
): (ids: FrameId[], index: number) => void {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const openInProject = useOpenInProject();
  return (ids, index) => {
    const target = ids[index];
    const here = frame()?.projectId;
    view(ids, index);
    if (target === undefined || here === undefined) {
      return;
    }
    queryClient
      .query(orpc.frames.get.queryOptions({ input: { id: target } }))
      .then((picked) => {
        if (picked.projectId !== here) {
          showToast({
            text: w().common.refElsewhere,
            action: { label: w().common.show, run: () => void openInProject(target) },
          });
        }
      })
      .catch(() => undefined); // the viewer reports the unreadable frame itself
  };
}
