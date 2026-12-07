import { computed } from 'vue';

import { byKind } from '../../shared/ui/index.ts';

import type { MaskKind, ToolPhase } from '../../shared/ui/index.ts';
import type { Ref } from 'vue';

/** The mask layer as the viewer holds it (a template ref): the part of `CMaskLayer`'s exposed face the area mode drives. */
export interface AreaLayer {
  pointer: (phase: ToolPhase, event: PointerEvent) => void;
  /** To `count` steps in force, as undo and redo go (the journal's rows seek). */
  seek: (count: number) => void;
  clear: () => void;
  cancel: () => void;
  /** The export (opaque black, white where painted, the frame's size; with remove or detail areas red holds the edit ones, green the detail ones and blue the remove ones), `undefined` where it cannot be made. */
  png: () => Promise<Blob | undefined>;
  /** A drop at the pointer of `event` turns the area under it into `to`, its pixels kept; false where no area of the other kind lies there. */
  retag: (event: Pick<MouseEvent, 'clientX' | 'clientY'>, to: MaskKind) => boolean;
  /** How many connected areas each kind holds. */
  areas: () => Readonly<Record<MaskKind, number>>;
  /** Which kinds of area are painted. */
  painted: Readonly<Record<MaskKind, boolean>>;
  empty: boolean;
  /** How many steps are in force. */
  steps: number;
  /** A stroke is being drawn (a press that has not moved yet is one too). */
  drawing: boolean;
}

/** What the area mode shows of its layer (`empty`, the kinds `painted`), the binding of its component and the acts the buttons and the stage's events pass on to it. */
export function layerView(layer: Ref<AreaLayer | null>) {
  return {
    /** The function ref of the mask layer's component: the layer the mode drives. */
    bindLayer: (el: unknown): void => {
      layer.value = el as AreaLayer | null;
    },
    empty: computed(() => layer.value?.empty ?? true),
    painted: computed(() => layer.value?.painted ?? byKind(() => false)),
    clear: (): void => {
      layer.value?.clear();
    },
    /** The stage's `tool` event goes to the layer. */
    route: (phase: ToolPhase, event: PointerEvent): void => {
      layer.value?.pointer(phase, event);
    },
    /** The other kind's icon was dropped at the pointer of `event`: the area under it takes `to`. */
    retag: (event: Pick<MouseEvent, 'clientX' | 'clientY'>, to: MaskKind): boolean =>
      layer.value?.retag(event, to) ?? false,
  };
}
