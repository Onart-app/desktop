import { maskModeOf } from '@onart/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';

import type { ModelInfo, ModelModeInfo } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/** The most layout boxes any mode of `modes` takes; 0: none of them takes boxes. */
const boxesLimitOf = (modes: readonly Pick<ModelModeInfo, 'boxes'>[]): number =>
  Math.max(0, ...modes.map((mode) => mode.boxes ?? 0));

/**
 * What the area editor offers on the parameters panel's model (`panelModel`, the model the edit runs on), found by the modes' inputs, never by a
 * name: `paints` when it has a mode that takes an init image and a mask (`maskModeOf`: the brush, the eraser and the kinds), `boxes` the most
 * layout boxes a mode of it takes (0: no «Рамки»). While the model list has not loaded, or no model is chosen, it offers nothing, so a row never
 * shows and then disappears. Call it in `setup`.
 */
export function useAreaSupport(panelModel: MaybeRefOrGetter<string | null | undefined>) {
  const { orpc } = useStudioApi();
  const models = useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));
  const info = computed(() => {
    const wanted = toValue(panelModel);
    return models.data.value?.find((model) => model.id === wanted);
  });
  return {
    paints: computed(() => info.value !== undefined && maskModeOf(info.value.modes) !== undefined),
    boxes: computed(() => (info.value === undefined ? 0 : boxesLimitOf(info.value.modes))),
  };
}

/** The model that draws the margin a crop tool grows: its id, its name for the tooltip and the sides it draws in one pass. */
export interface GrowModel {
  readonly id: string;
  readonly name: string;
  readonly limits: ModelInfo['limits'];
}

/**
 * The model that draws a margin the crop tool grows, found by its modes (`maskModeOf`), never by a name: the frame's own model when it
 * repaints an area, else the parameters panel's, else none (`null`: the margin cannot be drawn and the frame is only cut). While the model
 * list has not loaded nothing draws, so the tool never offers a grow it then takes back. Call it in `setup`.
 */
export function useGrowModel(
  frameModel: MaybeRefOrGetter<string | null | undefined>,
  panelModel: MaybeRefOrGetter<string | null | undefined>,
) {
  const { orpc } = useStudioApi();
  const models = useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));
  const drawing = (id: string | null | undefined): ModelInfo | undefined =>
    models.data.value?.find((model) => model.id === id && maskModeOf(model.modes) !== undefined);
  return computed<GrowModel | null>(() => {
    const found = drawing(toValue(frameModel)) ?? drawing(toValue(panelModel));
    return found === undefined ? null : { id: found.id, name: found.name, limits: found.limits };
  });
}

/**
 * Whether «Правити ділянку» can work: the parameters panel's model repaints an area or takes layout boxes (`useAreaSupport`). Call it in `setup`.
 */
export function useInpaintSupport(panelModel: MaybeRefOrGetter<string | null | undefined>) {
  const { paints, boxes } = useAreaSupport(panelModel);
  return computed(() => paints.value || boxes.value > 0);
}
