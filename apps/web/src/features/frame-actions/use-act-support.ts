import { detailAreasModeOf } from '@onart/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { chosenHelper, useEffectivePicks, useHelperChoices } from '../../entities/helpers/index.ts';
import { useSettings } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { actRefusals } from './act-refusal.ts';

import type { FrameId, HelperRow, ModelId } from '@onart/contracts';
import type { WhiteFact } from '../../entities/frame/index.ts';
import type { PickKind } from '../../entities/helpers/index.ts';
import type { ActRefusal, ActRefusals, HelperReady } from './act-refusal.ts';
import type { FrameActionId } from './frame-action-id.ts';

/**
 * Whether a model of each helper kind is installed, as the studio will read it for a press: the pick the user made, else the installed model ranked
 * first (`chosenHelper`, the rule the server's `pickOf` follows). A kind is `undefined` until its rows and the settings have arrived: nothing is refused
 * on a guess. Call it in `setup`.
 */
function useHelperReady() {
  const settings = useSettings();
  const picks = useEffectivePicks(() => settings.data.value?.helpers);
  const upscaler = useHelperChoices('upscaler');
  const cutout = useHelperChoices('cutout');
  const restorer = useHelperChoices('restorer');
  const readyOf = (kind: PickKind, rows: readonly HelperRow[] | undefined): boolean | undefined =>
    rows === undefined || settings.data.value === undefined
      ? undefined
      : chosenHelper(kind, rows, picks.value, undefined)?.state.state === 'present';
  return computed<HelperReady>(() => ({
    upscaler: readyOf('upscaler', upscaler.data.value?.items),
    cutout: readyOf('cutout', cutout.data.value?.items),
    restorer: readyOf('restorer', restorer.data.value?.items),
  }));
}

/** The image models that can run now (`models.list`), as the frame menu's judges read them. Call it in `setup`. */
function useListedModels() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));
}

/**
 * Whether an installed image model other than the frame's own stands (`models.list` lists what can run now): `undefined` while the list or the frame's model is
 * not known and the answer would depend on it, so nothing is refused on a guess. Call it in `setup`.
 */
function useOtherModelStands(modelOf: (id: FrameId) => ModelId | null | undefined) {
  const models = useListedModels();
  return (ids: readonly FrameId[]): boolean | undefined => {
    const listed = models.data.value;
    const [only, ...rest] = ids;
    if (listed === undefined || only === undefined || rest.length > 0) {
      return undefined;
    }
    const own = modelOf(only);
    if (own === undefined || own === null) {
      return listed.length > 1 ? true : undefined;
    }
    return listed.some((model) => model.id !== own);
  };
}

/**
 * Whether the frame's own model takes a start image to redraw a detail area on (`detailAreasModeOf`): `undefined` while the list or the frame's
 * model is not known, so nothing is refused on a guess. Call it in `setup`.
 */
function useDetailAreasStands(modelOf: (id: FrameId) => ModelId | null | undefined) {
  const models = useListedModels();
  return (ids: readonly FrameId[]): boolean | undefined => {
    const [only, ...rest] = ids;
    const own = only === undefined || rest.length > 0 ? undefined : modelOf(only);
    const listed = models.data.value;
    if (listed === undefined || own === undefined || own === null) {
      return undefined;
    }
    return (
      detailAreasModeOf(
        listed.find((model) => model.id === own),
        false,
      ) !== null
    );
  };
}

/**
 * Why a frame act that applies cannot act now (`actRefusals`): the helper acts with no model of their kind installed, «Вибілити фон» on frames with nothing to whiten (`whiteOf` reads
 * a frame's fact), «Той самий кадр на іншій моделі» when no other model is installed (`modelOf` reads a frame's model). `refusalsOf(ids)` is the refusals of the acts over those frames, for a menu's rows; `refusalOf(action, ids)` the one of an act, for the key and the press, which stay
 * silent on it (a dead key says nothing, the row's tooltip holds the reason). Reads queries, so a menu's computed follows them. Call it in `setup`.
 */
export function useActSupport(
  whiteOf: (id: FrameId) => WhiteFact | undefined,
  modelOf: (id: FrameId) => ModelId | null | undefined,
) {
  const ready = useHelperReady();
  const otherStands = useOtherModelStands(modelOf);
  const detailAreasStand = useDetailAreasStands(modelOf);
  const refusalsOf = (ids: readonly FrameId[]): ActRefusals =>
    actRefusals(ready.value, ids.map(whiteOf), otherStands(ids), detailAreasStand(ids));
  const refusalOf = (action: FrameActionId, ids: readonly FrameId[]): ActRefusal | undefined =>
    ids.length === 0 ? undefined : refusalsOf(ids)[action];
  return { refusalsOf, refusalOf };
}
