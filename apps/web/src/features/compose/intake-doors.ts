import { w } from '../../shared/i18n/index.ts';
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { modelInUse } from './composer.ts';
import { useDraftStore } from './draft-store.ts';
import { imageInputZones } from './named-intake.ts';
import {
  alreadyThere,
  draftMode,
  editsWithBase,
  holdsOnlyBase,
  modelTakesNoRefs,
  refLimit,
  refsFull,
  takesReferences,
} from './mode.ts';

import type { DragKind } from '../../shared/lib/index.ts';
import type { FrameId, ModelInfo } from '@onart/contracts';
import type { ComputedRef } from 'vue';
import type { ModeChoice } from './mode.ts';
import type { ImageInputZone } from './named-intake.ts';

/** Why a picture cannot join the references now: the model takes none, the stack holds all the picked mode takes, or every picture asked for is among them. */
export type RefsRefusal = 'none' | 'full' | 'there';

/** What each refusal says: the viewer's tooltip. A menu leaves the row out instead. */
export const refsRefusalWords = (refusal: RefsRefusal): string =>
  ({ none: modelTakesNoRefs, full: refsFull, there: alreadyThere })[refusal]();

/** What {@link refsRefusalOf} reads. */
interface RefsFacts {
  /** The model the panel generates with; `undefined` while the list is not read (nothing is claimed then). */
  info: ModelInfo | undefined;
  /** The mode the references pick (`draftMode`). */
  choice: ModeChoice | null;
  /** The ids of the references the draft holds. */
  held: readonly string[];
  /** The ids that would be added. */
  ids: readonly string[];
}

/**
 * Why adding `ids` to the references would be refused, as the intake refuses it at the turn, or null: the model takes no references, none
 * of the pictures is new (they are among the references), or the picked mode holds all it takes and one of them is new. The one reading
 * the menus, the viewer's row and the zone's own doors share.
 */
export function refsRefusalOf({ info, choice, held, ids }: RefsFacts): RefsRefusal | null {
  if (info === undefined) {
    return null;
  }
  if (!takesReferences(info)) {
    return 'none';
  }
  if (ids.length === 0) {
    return null;
  }
  if (ids.every((id) => held.includes(id))) {
    return 'there';
  }
  const limit = refLimit(choice);
  return limit !== null && held.length >= limit && !holdsOnlyBase(info) ? 'full' : null;
}

/**
 * What the panel already knows of the presses that go to it from outside the panel (the frame menu, the selection bar, the viewer): `refs` is
 * why `selected()` cannot join the references (the row stays out), `helperBusy` that the language model has a job (no «Промт із зображення»),
 * `paramsReady` that `models.list` is in (no «Застосувати параметри» before). The keys keep their toasts. Call it in `setup`.
 */
export function useIntakeDoors(selected: () => readonly FrameId[] = () => []): {
  refs: ComputedRef<RefsRefusal | null>;
  /** The panel's model edits from a base: a single picture can go to the base or to the references. */
  editsBase: ComputedRef<boolean>;
  helperBusy: ComputedRef<boolean>;
  /** The named picture inputs the panel's model takes: a frame menu row each («Як контроль»). */
  images: ComputedRef<ImageInputZone[]>;
  paramsReady: ComputedRef<boolean>;
} {
  const { orpc } = useStudioApi();
  const draft = useDraftStore();
  const models = useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));
  const info = computed(() => modelInUse(models.data.value, draft.modelId));
  return {
    refs: computed(() =>
      refsRefusalOf({
        info: info.value,
        choice: info.value === undefined ? null : draftMode(info.value, draft),
        held: draft.refs.map((entry) => entry.id),
        ids: selected(),
      }),
    ),
    editsBase: computed(() => info.value !== undefined && editsWithBase(info.value)),
    helperBusy: computed(() => draft.helperBusy),
    images: computed(() => (info.value === undefined ? [] : imageInputZones(info.value.modes))),
    paramsReady: computed(() => models.data.value !== undefined),
  };
}

/** What {@link refsZoneOf} reads of the panel. */
interface ZoneFacts {
  /** The model takes references at all. */
  takes: boolean;
  /** The picked mode holds all the references it takes. */
  full: boolean;
  /** The model edits from a base, so the zone's «База» side takes a picture even when the row is full. */
  aimable: boolean;
  /** A project is on screen: an uploaded file has somewhere to go. */
  hasProject: boolean;
  /** The ids of the frames being carried over the page, or null when none is. */
  carried: readonly string[] | null;
  /** The ids of the references the draft holds. */
  held: readonly string[];
}

/** What the references zone offers now: the drags it lights for, and why its add button is refused (null: it works). */
export interface ZoneDoors {
  accepts: readonly DragKind[];
  addReason: string | null;
}

/**
 * What the references zone offers: it lights only for a drop it would take. Frames are not lit for when the row is full (unless «База» still takes one)
 * or when every frame carried is among the references already; files not when no project could keep them, nor when the row is full and
 * no base side exists. The add button picks files, so it is refused for a full row and for no project, with the reason.
 */
export function refsZoneOf({
  takes,
  full,
  aimable,
  hasProject,
  carried,
  held,
}: ZoneFacts): ZoneDoors {
  if (!takes) {
    return { accepts: [], addReason: null };
  }
  const there = carried !== null && carried.length > 0 && carried.every((id) => held.includes(id));
  const frames = aimable || (!full && !there);
  const files = hasProject && (aimable || !full);
  return {
    accepts: [...(frames ? (['frame'] as const) : []), ...(files ? (['file'] as const) : [])],
    addReason: full ? refsFull() : hasProject ? null : w().web.shared.lib.engineWords.noProject,
  };
}
