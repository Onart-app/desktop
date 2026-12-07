import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { otherModelRequestOf, requestSourceOfId } from './frame-request.ts';

import type { FrameId, ModelId, ModelInfo, RequestIssue, RetargetDrop } from '@onart/contracts';
import type { RequestSource } from './frame-request.ts';

/** The words of «Той самий кадр на іншій моделі». */
const words = () => w().web.features.compose.otherModel;

/** The kind of picture a request issue says the model has no place for; any other issue reads as «no mode». */
const CANNOT_KIND: Partial<Record<RequestIssue['code'], keyof ReturnType<typeof words>['cannot']>> =
  {
    'refs-count': 'refs',
    'init-not-taken': 'init',
    'mask-not-taken': 'mask',
    'image-not-taken': 'image',
    'prompt-missing': 'prompt',
  };

/** Why a model cannot take a frame's request, as a disabled row says it: the short reason first, the whole line for its tooltip. */
export function cannotWords(issues: readonly RequestIssue[]): { meta: string; line: string } {
  const reasons = issues.map((issue) => words().cannot[CANNOT_KIND[issue.code] ?? 'mode']);
  const [first] = reasons;
  return {
    meta: first?.meta ?? words().cannot.mode.meta,
    line: [...new Set(reasons.map((reason) => reason.line))].join('. '),
  };
}

/** The fields a request lost on its way to another model, as the toast names them: «профіль, LoRA». */
export function droppedWords(dropped: readonly RetargetDrop[]): string {
  return dropped.map((field) => words().dropped[field]).join(', ');
}

/**
 * The models «Той самий кадр на іншій моделі» offers: every listed model but the frame's own, in the list's order; one that no mode of
 * takes the request's pictures stands with the reason (`reason`). With no request known yet (`source` undefined) none is refused.
 */
export function otherModelChoices(
  models: readonly ModelInfo[],
  own: ModelId,
  source: RequestSource | undefined,
) {
  return models
    .filter((model) => model.id !== own)
    .map((model) => {
      const fitted = source === undefined ? undefined : otherModelRequestOf(source, model);
      return {
        id: model.id,
        name: model.name,
        ...(fitted?.ok === false ? { reason: cannotWords(fitted.issues) } : {}),
      };
    });
}

/**
 * The submenu's rows for the frame `frameId` names (undefined: none asked): the other installed models, each with the reason it
 * cannot take the frame's request, read from the frame's request (a frame, its thread, its turn: cached once read). Empty until
 * the models and the request are in. Call it in `setup`.
 */
export function useOtherModelChoices(frameId: () => FrameId | undefined) {
  const { client, orpc } = useStudioApi();
  const models = useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));
  const found = useQuery({
    queryKey: computed(() => ['other-model-source', frameId() ?? null]),
    queryFn: async () => {
      const id = frameId();
      return id === undefined ? null : ((await requestSourceOfId(client, id)) ?? null);
    },
    enabled: computed(() => frameId() !== undefined),
    staleTime: Infinity,
  });
  return computed(() => {
    const own = found.data.value?.frame.model;
    return models.data.value === undefined || own === undefined
      ? []
      : otherModelChoices(models.data.value, own, found.data.value?.source);
  });
}
