import { useCropFrame, useGrowModel } from '../../features/frame-actions/index.ts';
import { useBackendLost } from '../../shared/api/index.ts';
import { useCropMode } from './use-crop-mode.ts';

import type { Frame, FrameId } from '@onart/contracts';
import type { Ref } from 'vue';

/** What the viewer's crop tool reads of the viewer and asks of it. */
export interface PreviewCropEnv {
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The open frame's record, once it is in. */
  frame: () => Frame | undefined;
  /** Two frames are compared: there is no frame to cut. */
  comparing: () => boolean;
  /** Why the tool cannot start on the open frame (it is in the trash), or null. */
  refusal: () => string | null;
  /** Asks the page to show a frame. */
  open: (id: FrameId) => void;
  /** The area mode, which gives way to the tool: whether it is on, and how it ends. */
  area: { on: Readonly<Ref<boolean>>; leave: () => void };
  /** The side panel returns from «На всю область» (`false`). */
  setFull: (on: boolean) => void;
  /** The parameters panel's model: it draws a margin where the frame's own does not. */
  panelModel: () => string | null | undefined;
}

/**
 * The viewer's crop tool wired to the viewer (`useCropMode` over what the studio and the page give it): the studio's call (`useCropFrame`),
 * the model that draws a margin (the frame's own, else the panel's: `useGrowModel`) and whether the studio answers. The area mode gives its
 * borrowed view back first when the tool starts, so the tool's own choice (the side panel back) is the last word. Call it in `setup`.
 */
export function usePreviewCrop(env: PreviewCropEnv) {
  const cut = useCropFrame();
  // an imported picture has no model of its own: the panel's draws the margin
  const grower = useGrowModel(() => {
    const open = env.frame();
    return open !== undefined && 'model' in open ? open.model : undefined;
  }, env.panelModel);
  const lost = useBackendLost();
  return useCropMode({
    frameId: env.frameId,
    frame: env.frame,
    comparing: env.comparing,
    refusal: env.refusal,
    open: env.open,
    prepare: () => {
      if (env.area.on.value) {
        env.area.leave();
      }
      env.setFull(false);
    },
    grower: () => grower.value,
    offline: () => lost.value,
    cut,
  });
}
