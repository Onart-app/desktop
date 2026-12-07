import { textModeOf } from '@onart/contracts';

import { showToast } from '../../shared/ui/index.ts';
import { errorToast } from './error-text.ts';
import {
  noParamsText,
  otherModelRequestOf,
  rerunRequestOf,
  requestSourceOfId,
} from './frame-request.ts';
import { cannotWords, droppedWords } from './other-model.ts';
import { w } from '../../shared/i18n/index.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { FrameId, GenerationRequest, ModelId, ModelInfo } from '@onart/contracts';

/** The request that makes `id` again (a procedure's frame: that of the frame it comes from), or undefined when the frame has none. */
async function rerunRequestOfId(
  client: StudioClient,
  id: FrameId,
  count: number,
): Promise<GenerationRequest | undefined> {
  const found = await requestSourceOfId(client, id);
  if (found === undefined) {
    return undefined;
  }
  const { frame, source } = found;
  if (!source.own) {
    return rerunRequestOf(frame, source.request, count);
  }
  // no generation turn is left: the request is the frame's own record, generated in the model's plain mode
  const models = await client.models.list();
  const info = models.find((model) => model.id === source.frame.model);
  const mode = textModeOf(info?.modes ?? [])?.name;
  return mode === undefined ? undefined : rerunRequestOf(frame, { ...source.request, mode }, count);
}

/**
 * «Згенерувати ще раз»: for each frame that carries a request, one generation with that request and `count` new random
 * seeds (the panel's count), into the frame's own project and thread; the panel itself is not changed. `send` submits one request and answers
 * its outcome (`'sent'` or a refusal the caller words). The frames with no request are skipped; when none has one a toast says so
 * (only a drop can bring such frames: the rows and buttons are hidden). It stops at the first refusal and answers its outcome.
 */
export async function rerunFrames<Outcome extends string>(
  client: StudioClient,
  ids: readonly FrameId[],
  send: (request: GenerationRequest) => Promise<Outcome>,
  count = 1,
): Promise<Outcome | 'sent' | 'failed'> {
  let sent = false;
  for (const id of ids) {
    let request: GenerationRequest | undefined;
    try {
      request = await rerunRequestOfId(client, id, count);
    } catch (error) {
      showToast(errorToast(error, w().web.features.compose.frameNotRead));
      return 'failed';
    }
    if (request === undefined) {
      continue;
    }
    const outcome = await send(request);
    if (outcome !== 'sent') {
      return outcome;
    }
    sent = true;
  }
  if (!sent) {
    showToast({ text: noParamsText() });
  }
  return sent ? 'sent' : 'failed';
}

/**
 * «Той самий кадр на іншій моделі»: the request of frame `id` fitted to `model` (`otherModelRequestOf`: the frame's seed, project and
 * thread, `of` the frame) goes out as one generation; the panel itself is not changed. After it went, one toast names what the model did not
 * take. A frame with no request, a model that is gone or one that cannot take the frame's pictures sends nothing and a toast says why. `send`
 * submits one request and answers its outcome, as for `rerunFrames`.
 */
export async function otherModelFrame<Outcome extends string>(
  client: StudioClient,
  id: FrameId,
  model: ModelId,
  send: (request: GenerationRequest) => Promise<Outcome>,
): Promise<Outcome | 'sent' | 'failed'> {
  const words = w().web.features.compose;
  let found: Awaited<ReturnType<typeof requestSourceOfId>>;
  let target: ModelInfo | undefined;
  try {
    found = await requestSourceOfId(client, id);
    target = (await client.models.list()).find((one) => one.id === model);
  } catch (error) {
    showToast(errorToast(error, words.frameNotRead));
    return 'failed';
  }
  if (found === undefined || target === undefined) {
    showToast({ text: found === undefined ? noParamsText() : words.otherModel.gone });
    return 'failed';
  }
  const fitted = otherModelRequestOf(found.source, target);
  if (!fitted.ok) {
    showToast({ text: cannotWords(fitted.issues).line });
    return 'failed';
  }
  const outcome = await send(fitted.request);
  if (outcome === 'sent' && fitted.dropped.length > 0) {
    showToast({ text: words.otherModel.notCarried(droppedWords(fitted.dropped)) });
  }
  return outcome;
}
