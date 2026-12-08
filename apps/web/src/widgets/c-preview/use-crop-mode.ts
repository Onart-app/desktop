import { computed, ref } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useAreaAsk } from './use-area-ask.ts';
import { useCropApply } from './use-crop-apply.ts';
import { useCropState } from './use-crop-state.ts';

import type { Frame, FrameId } from '@onart/contracts';
import type { CropCall, GrowModel } from '../../features/frame-actions/index.ts';
import type { MaskKey } from './mask-keys.ts';

/** What the crop mode reads of the viewer and asks of it. */
export interface CropSource {
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The open frame's record, once it is in. */
  frame: () => Frame | undefined;
  /** Two frames are compared: there is no frame to cut. */
  comparing: () => boolean;
  /** Why the mode cannot start on the open frame (it is in the trash), or null. */
  refusal: () => string | null;
  /** Asks the page to show a frame (the mode was asked for another one than the open one). */
  open: (id: FrameId) => void;
  /** Makes room for the mode before it starts (the side panel returns from «На всю область», the area mode ends). */
  prepare: () => void;
  /** The model that draws a margin (the frame's own, else the panel's), or null: none does and the frame is only cut. */
  grower: () => GrowModel | null;
  /** The studio does not answer: nothing can be sent. */
  offline: () => boolean;
  /** Asks the studio for the new frame (`useCropFrame`); whether it took the act. */
  cut: (id: FrameId, call: CropCall) => Promise<boolean>;
}

/**
 * The viewer's crop-and-canvas tool («Кадрувати…»). The user drags the frame's edges over the open picture (outward grows a margin a model
 * draws, inward cuts), drags inside it to move the picture under the frame, scales the picture, or types an exact width and height with an
 * anchor (the old picture's place on the new canvas); its state is `useCropState`'s. «Застосувати» makes a new frame beside the old
 * (`useCropFrame`) and is refused while nothing has changed. Where the picture is enlarged past its own pixels with no margin the bar asks
 * once whether the model redraws it (`asking`). This owns when the tool is on, what its keys and buttons do and the studio's call; the layer
 * draws the frame and tells its new state (`setState`). `ask` opens the tool on a frame, from the gallery's row (the viewer shows the frame
 * first). Leaving the tool, or a new frame, drops the state: nothing is kept for the next visit. The keys are the area mode's (`maskKeyOf`):
 * Enter applies, Esc leaves, the rest rest.
 */
export function useCropMode(source: CropSource) {
  const on = ref(false);
  const size = computed(() => {
    const open = source.frame();
    return open === undefined
      ? { width: 1, height: 1 }
      : { width: open.width, height: open.height };
  });
  const held = useCropState({ size: () => size.value, grower: source.grower });

  /** Why «Застосувати» is refused now, or null. */
  const refused = computed(() => {
    if (held.untouched.value) {
      return w().common.cropWhole;
    }
    return source.offline() ? w().common.noLink : null;
  });
  const applying = useCropApply({
    on,
    frameId: source.frameId,
    state: () => held.state.value,
    refused: () => refused.value,
    mustAsk: () => held.mustAsk.value,
    redraw: held.redraw,
    cut: source.cut,
  });

  /** Opens the tool on the open frame, the frame the whole picture; refused with a toast where it cannot work. */
  function begin(): void {
    const open = source.frame();
    if (open === undefined || source.comparing()) {
      return;
    }
    const why = source.refusal();
    if (why !== null) {
      showToast({ text: why });
      return;
    }
    source.prepare();
    held.reset();
    applying.asking.value = false;
    on.value = true;
  }

  const panel = usePanelShut();

  /** Esc, «Скасувати»: the tool ends and the state goes. */
  function leave(): void {
    on.value = false;
  }

  // another frame, or a closed viewer, ends the tool
  const ask = useAreaAsk(source, begin, leave);

  return {
    ...held,
    ...applying,
    on,
    size,
    grower: computed(() => source.grower()),
    refused,
    /** The outward drag stopped at the picture's edge: no model draws a margin. */
    blocked: (): void => {
      showToast({ text: w().web.widgets.cPreview.crop.noGrow });
    },
    scaleBy: (factor: number): void => {
      if (on.value) {
        held.scaleBy(factor);
      }
    },
    leave,
    /** The gallery's row asked for this frame: the viewer shows it, then the tool opens. */
    ask: (id: FrameId): void => {
      ask(id, null);
    },
    /** The viewer's own door: the tool on the open frame. */
    enter: begin,
    /** What each key of the area mode's table does here: Enter applies, Esc leaves (the question of the redraw first, then the open sizes), the tool keys rest. */
    runKey: (key: MaskKey): void => {
      if (key === 'done') {
        void applying.apply();
      } else if (key === 'leave' && applying.asking.value) {
        applying.asking.value = false;
      } else if (key === 'leave' && panel.open.value) {
        panel.shut.value += 1;
      } else if (key === 'leave') {
        leave();
      }
    },
    /** The bar says whether its open part is up (Esc shuts it before it leaves the tool). */
    setPanelOpen: panel.setOpen,
    /** Changes each time Esc asked the bar to shut its open part. */
    panelShut: panel.shut,
  };
}

/** The bar's open part (the sizes): whether it is up, and a counter of the Esc presses that ask it to shut, the typed sizes kept. */
function usePanelShut() {
  const open = ref(false);
  const shut = ref(0);
  return {
    open,
    shut,
    setOpen: (up: boolean): void => {
      open.value = up;
    },
  };
}

/** The crop mode, as the viewer's template and its bar read it. */
export type CropMode = ReturnType<typeof useCropMode>;
