import { computed, ref, watch } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { showToast, defaultBrush } from '../../shared/ui/index.ts';
import { layerView } from './area-layer.ts';
import { maskKeyActs } from './mask-key-acts.ts';
import { frameFileName, maskFileUrl } from '../../entities/frame/index.ts';
import { useAreaActs } from './use-area-acts.ts';
import { useAreaAsk } from './use-area-ask.ts';
import { useBoxesTool } from './use-area-boxes.ts';
import { useAreaSend } from './use-area-send.ts';
import { useToolInForce } from './use-tool-in-force.ts';

import type { Frame, FrameId, LayoutBox } from '@onart/contracts';
import type { AreaBoxes } from './use-area-boxes.ts';
import type { MaskRef } from '../../entities/frame/index.ts';
import type { AreaLayer } from './area-layer.ts';
import type { MaskKind } from '../../shared/ui/index.ts';
import type { AreaTool } from './mask-keys.ts';
import type { Ref } from 'vue';

/** What the area mode reads of the viewer and asks of it. */
export interface AreaSource {
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The open frame's record, once it is in. */
  frame: () => Frame | undefined;
  /** Two frames are compared: there is no frame to paint on. */
  comparing: () => boolean;
  /** Why the mode cannot start on the open frame with the brush on `paints` (in the trash, the panel's model has no mode for the edit kind, the frame's model takes no start image for the detail kind), or null. */
  refusal: (paints: MaskKind) => string | null;
  /** Asks the page to show a frame (the mode was asked for another one than the open one). */
  open: (id: FrameId) => void;
  /** The template ref of the mask layer (the stage's overlay, the phone's picture): the mode drives the layer through it. */
  layer: Ref<AreaLayer | null>;
  /**
   * The view the mode takes while it is on: `enter` switches the viewer to «На всю область» (remembering the view that was), `restore` puts
   * that view back. Called as the mode turns on and off, however it ends.
   */
  view: { enter: () => void; restore: () => void };
  /** The painted area (null: none painted) and the layout boxes are confirmed: they go to the parameters panel, and the viewer gets out of its way. */
  handOff: (id: FrameId, mask: MaskRef | null, boxes: LayoutBox[]) => void;
  /** Whether the panel's model repaints an area: the brush, the eraser and the kinds are on offer. */
  paints: () => boolean;
  /** The most layout boxes the panel's model takes; 0: none, and the «Рамки» tool is not offered. */
  boxLimit: () => number;
  /** The boxes the panel holds for the open frame (where it is the base of the edit), which a visit starts from. */
  held: () => readonly LayoutBox[];
}

/** «Застосувати»: the area and the boxes are sent (`useAreaSend`), and the visit's rows give way to the hand-off's own, which the panel records. */
function useSending(
  source: AreaSource,
  acts: ReturnType<typeof useAreaActs>,
  empty: Readonly<Ref<boolean>>,
  boxes: AreaBoxes,
) {
  const handOff: AreaSource['handOff'] = (id, mask, spoken) => {
    acts.fold();
    source.handOff(id, mask, spoken);
  };
  return useAreaSend(
    { frame: source.frame, layer: source.layer, handOff, boxes: boxes.spoken },
    empty,
  );
}

/** What leaving the mode reads of it. */
interface LeavingEnv {
  layer: Ref<AreaLayer | null>;
  acts: ReturnType<typeof useAreaActs>;
  /** The mode is on; leaving turns it off. */
  on: Ref<boolean>;
  /** The layer is mounted for this frame: an ended visit's strokes are still there to come back to. */
  started: Ref<boolean>;
  /** Nothing is painted. */
  empty: Readonly<Ref<boolean>>;
  /** Brings the mode back (the toast's «Скасувати»). */
  begin: () => void;
}

/** The mode shows the picture on the whole area while it is on, and the view before it comes back however it ends (Esc, ✗, «Застосувати», another frame). */
function followView(on: Ref<boolean>, view: AreaSource['view']): void {
  watch(
    on,
    (now) => {
      if (now) {
        view.enter();
      } else {
        view.restore();
      }
    },
    { flush: 'sync' },
  );
}

/**
 * The two ways out of the mode that apply nothing. `leave` is Esc: a stroke being drawn is called off first (a press that has not moved is one
 * too, and `trackPress` leaves it to this key), the mode stays; the next Esc ends the mode, and the strokes stay while the viewer stays on this
 * frame. `cancel` is ✗ «Скасувати»: it ends the mode as Esc does, and with an area painted a toast says so, whose «Скасувати» brings the mode
 * back with the painting (all there still, so it costs nothing).
 */
function useLeaving({ layer, acts, on, started, empty, begin }: LeavingEnv) {
  function leave(): void {
    if (layer.value?.drawing === true) {
      layer.value.cancel();
      return;
    }
    acts.end();
    on.value = false;
  }

  function cancel(): void {
    const had = !empty.value;
    leave();
    if (!on.value && had) {
      // another frame or a closed viewer dropped the strokes meanwhile: nothing to come back to
      const back = (): void => {
        if (started.value) {
          begin();
        }
      };
      showToast({
        text: w().web.widgets.cPreview.area.notApplied,
        action: { label: w().common.undo, run: back },
      });
    }
  }

  return { leave, cancel };
}

/** The open frame's name, said in the journal's rows and the panel's toast. */
function nameOf(source: AreaSource): string | undefined {
  const open = source.frame();
  return open === undefined ? undefined : frameFileName(open);
}

/** The tip a fresh mask starts with on the open frame. */
const tipOf = (source: AreaSource): number => {
  const open = source.frame();
  return open === undefined ? 0 : defaultBrush(open);
};

/** Whether the mode may open now with the brush on `paints`: a frame is open and not compared; where it cannot work the refusal is said in a toast. */
function mayBegin(source: AreaSource, paints: MaskKind): boolean {
  const why = source.refusal(paints);
  if (source.frame() === undefined || source.comparing()) {
    return false;
  }
  if (why !== null) {
    showToast({ text: why });
  }
  return why === null;
}

/** The state of the mode and its visit, as plain refs. */
function useVisit() {
  return {
    /** The mode is on: the stage's tool is the brush and the tools stand in the stage's floating bar. */
    on: ref(false),
    tool: ref<AreaTool>('brush'),
    /** The layer is mounted for this frame (the mode was entered on it). */
    started: ref(false),
    /** A new number remounts the layer with a fresh mask. */
    layerKey: ref(0),
    initial: ref<string | undefined>(undefined),
    /** The kind of area the brush paints: the fix areas (as ever), the remove areas or the detail areas. */
    kind: ref<MaskKind>('edit'),
    brush: ref(1),
  };
}

/**
 * The viewer's area mode («Правити ділянку»): the user paints the areas to remove (`kind` remove), to fix or change (`kind` edit, the one a fresh mode starts on) and to detail (`kind` detail) on the open frame.
 * It owns the mode's state (`on`, the tool, the kind and the tip), the layer (`started`: it is mounted once the mode was entered on this frame, and stays mounted when the user leaves, so Esc
 * keeps the strokes; a new frame or a closed viewer drops them) and what its keys and buttons do. `ask` opens the mode on a frame, from
 * the panel's right click or the gallery (the viewer shows the frame first), with the panel's area as the layer's first layer (read from the studio's copy
 * when this page did not paint it, a reloaded draft's included). `done` sends the area (`useAreaSend`) as the intent `masked`. Each committed step of the layer is a row of the action history
 * (`useAreaActs`): the bar's ↶ and ↷ and Ctrl+Z / Ctrl+Y move through them, «Готово» folds them into the hand-off's row and a cancel into one
 * row «Ділянку намальовано». `enter` is the viewer's own button and key: the mode on the open frame, with the strokes of this visit kept. `inForce` is the tool that
 * works now (the chosen one, its opposite while Alt is held, the hand while Space or the wheel's button is), `handing` says it is the hand, `paintTool` is the tool the layer wears.
 */
export function useAreaMode(source: AreaSource) {
  const { layer } = source;
  const view = layerView(layer);
  const acts = useAreaActs({ layer, frameId: source.frameId, name: () => nameOf(source) });
  const { on, tool, started, layerKey, initial, kind, brush } = useVisit();
  const boxed = useBoxesTool({ source, tool, on, empty: view.empty });
  const { boxes } = boxed;
  const send = useSending(source, acts, view.empty, boxes);
  const { inForce, handing, paintTool, boxing } = useToolInForce({ tool, on, layer });
  followView(on, source.view);

  /** The tip a fresh mask starts with (1/16 of the frame's short side), which a double click on the size restores. */
  const defaultTip = computed(() => tipOf(source));

  /** Opens the mode on the open frame, starting from `mask` when this page painted it; refused with a toast where it cannot work. */
  function begin(mask: MaskRef | null, paints?: MaskKind): void {
    if (!mayBegin(source, paints ?? 'edit')) {
      return;
    }
    const fresh = mask !== null || !started.value;
    if (fresh) {
      acts.drop();
      initial.value = mask === null ? undefined : maskFileUrl(mask.id);
      layerKey.value += 1;
      brush.value = defaultTip.value;
      tool.value = boxed.startTool();
      boxes.reset(source.held());
    }
    // a fresh mask paints edit areas unless the entry says otherwise; a kept one goes on with the kind it had
    kind.value = paints ?? (fresh ? 'edit' : kind.value);
    started.value = true;
    on.value = true;
    acts.begin(fresh);
  }

  /**
   * Opens the mode on frame `id` with `mask` as the first layer: the viewer shows the frame first when another one (or none) is open.
   * The panel's right click on its edit toggle and the gallery's row and key come here.
   */
  const ask = useAreaAsk(source, begin, () => {
    // another frame, or a closed viewer: the mode and its strokes are dropped
    acts.drop();
    on.value = false;
    started.value = false;
    initial.value = undefined;
    tool.value = 'brush';
    kind.value = 'edit';
    boxes.reset([]);
  });

  /** The mode on the open frame with the strokes of this visit kept; `paints` sets the kind the brush starts with (the edit kind, or the one it had). */
  const enter = (paints?: MaskKind): void => {
    begin(null, paints);
  };
  const { leave, cancel } = useLeaving({
    layer,
    acts,
    on,
    started,
    empty: view.empty,
    begin: () => {
      enter();
    },
  });

  return {
    ...view,
    ...send,
    canUndo: acts.canUndo,
    canRedo: acts.canRedo,
    undo: acts.undo,
    redo: acts.redo,
    onStep: acts.onStep,
    on,
    started,
    layerKey,
    initial,
    tool,
    kind,
    inForce,
    handing,
    paintTool,
    boxing,
    ...boxed.facts,
    brush,
    defaultTip,
    ask,
    enter,
    leave,
    cancel,
    /** What each key of the mode does (`maskKeyOf`). */
    runKey: maskKeyActs({ tool, brush, done: send.done, leave, paints: boxed.paints }),
  };
}

/** The area mode, as the viewer's template and the layer component read it. */
export type AreaMode = ReturnType<typeof useAreaMode>;
