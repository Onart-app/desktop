import { ANONYMOUS_PROMPTS_KEY, areaRouteOf } from '@onart/contracts';
import { computed } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { generationTarget, useProjectScope } from '../../entities/project/index.ts';
import { useActQuestion } from './act-question.ts';
import { areaRoutesOf, withAreaTexts } from './area-route.ts';
import {
  detailAreasOf,
  detailOnlyOf,
  detailOnlyRequest,
  writeDetailPrompts,
} from './detail-act.ts';
import { showFirstSeed } from './generate-send.ts';
import { actSize, buildAct, needsQuestion } from './matrix.ts';
import { shapeChosen } from './size.ts';

import type { SubmitPart } from '../../entities/frame/index.ts';
import type { AssistantGap } from './assistant-gap.ts';
import type { AreaRoutes, RoutesRead } from './area-route.ts';
import type { Composer } from './composer.ts';
import type { DetailOnly } from './detail-act.ts';
import type { useDraftStore } from './draft-store.ts';
import type { GenerateOutcome, Sender, useEngineMissing } from './generate-send.ts';
import type { DraftSnapshot } from './request.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { GenerationRequest, ProjectId } from '@onart/contracts';

/** The draft as plain values for `buildRequest`. */
function snapshotOf(draft: ReturnType<typeof useDraftStore>): DraftSnapshot {
  return {
    prompt: draft.prompt,
    negative: draft.negative,
    negativeOn: draft.negativeOn,
    style: draft.style,
    transparent: draft.transparent,
    refs: draft.refs.map((entry) => entry.id),
    images: Object.fromEntries(
      Object.entries(draft.images).map(([name, list]) => [name, list.map((entry) => entry.id)]),
    ),
    base: draft.base,
    baseApplied: draft.baseApplied,
    startImage: draft.startImage,
    strength: draft.strength,
    mask: draft.mask,
    boxes: draft.boxes,
    loras: draft.loras,
    aspect: draft.aspect,
    size: draft.size,
    sizeBase: draft.sizeBase,
    count: draft.count,
    steps: draft.steps,
    cfg: draft.cfg,
    sampler: draft.sampler,
    scheduler: draft.scheduler,
    params: { ...draft.params },
    seed: draft.seed,
    seedFixed: draft.seedFixed,
    shaped: shapeChosen(draft.sizeState(), draft.ratioPicked),
  };
}

/**
 * What a series' press is after its requests ran one after the other and stopped at `outcome`: `sent` when all went, the refusal's own
 * word when nothing went, and `partial` when a missing model file stopped it after some went (the frames are made, the panel says both
 * facts). Another failure after some went stays `sent`: `send` toasted it.
 */
export function actOutcome(sent: number, outcome: GenerateOutcome): GenerateOutcome {
  if (sent === 0) {
    return outcome;
  }
  return outcome === 'model-files' ? 'partial' : 'sent';
}

/**
 * A matrix: the requests go one after the other, each its own turn; a refusal stops the rest and what was sent stays. `send`
 * adds a sent request's part to `parts`; the caller records them as ONE row of the history, so one Ctrl+Z takes back the whole act.
 */
async function runAct(
  requests: readonly GenerationRequest[],
  send: (request: GenerationRequest, parts: SubmitPart[]) => Promise<GenerateOutcome>,
): Promise<{ parts: SubmitPart[]; outcome: GenerateOutcome }> {
  const parts: SubmitPart[] = [];
  let outcome: GenerateOutcome = 'sent';
  for (const request of requests) {
    outcome = await send(request, parts);
    if (outcome !== 'sent') {
      break;
    }
  }
  return { parts, outcome: actOutcome(parts.length, outcome) };
}

/**
 * An act whose requests carry detail areas beside edit or remove areas: the assistant writes the detail areas' texts as it does for a
 * detail-only pass (one call for the act) and every request carries them, so the panel's prompt stays the edit areas' text. The act
 * goes as it is where the base is no gallery frame, the detail route says the ready text (`areaRouteOf`: a «Задум» still asks the
 * assistant) or the assistant has no text (the toast said why); null where the press stopped.
 */
async function withDetailTexts(
  act: readonly GenerationRequest[],
  client: StudioClient,
  draft: ReturnType<typeof useDraftStore>,
  at: {
    frames: ReturnType<typeof useFrameStore>;
    projectId: ProjectId | null;
    routes: RoutesRead;
    gap: () => AssistantGap | null;
  },
): Promise<readonly GenerationRequest[] | null> {
  const pass = detailAreasOf(draft);
  const [first] = act;
  if (pass === null || first?.detail === undefined) {
    return act;
  }
  const typed = first.detail.prompt ?? '';
  const route = areaRouteOf(typed.trim() === '' ? await at.routes() : undefined, 'detail', {
    prompt: typed,
    idea: draft.idea,
  });
  if (route !== 'assistant') {
    return act;
  }
  const written = await writeDetailPrompts(client, draft, at.frames, {
    pass,
    request: first,
    projectId: at.projectId,
    gap: at.gap(),
  });
  if (written.kind === 'stopped') {
    return null;
  }
  return written.kind === 'without'
    ? act
    : act.map((request) =>
        request.detail === undefined
          ? request
          : { ...request, detail: { ...request.detail, areas: written.areas } },
      );
}

/** The requests for the panel as it is now (one per combination of a matrix prompt), or why there are none. */
function actNow(
  composer: Composer,
  scope: ReturnType<typeof useProjectScope>,
  draft: ReturnType<typeof useDraftStore>,
  busy: boolean,
): GenerationRequest[] | Exclude<GenerateOutcome, 'sent' | 'partial'> {
  const { info, choice } = composer;
  const target = generationTarget(scope);
  if (target === null) {
    return 'no-project';
  }
  if (info.value === undefined && composer.models.value?.length === 0) {
    return 'no-model';
  }
  if (info.value === undefined || choice.value === undefined || busy) {
    return 'failed';
  }
  const context = {
    info: info.value,
    choice: choice.value,
    projectId: target.projectId,
    threadId: target.threadId,
  };
  return buildAct(snapshotOf(draft), context) ?? 'empty';
}

/**
 * The assistant's part of a press, as the profile's routes say: the remove and fix areas' texts, then the detail areas'. The switches
 * are read once per press, for the workspace the page shows. Null where the press stopped.
 */
async function withAssistantTexts(
  requests: readonly GenerationRequest[],
  at: {
    client: StudioClient;
    draft: ReturnType<typeof useDraftStore>;
    composer: Composer;
    scope: ReturnType<typeof useProjectScope>;
    frames: ReturnType<typeof useFrameStore>;
    gap: () => AssistantGap | null;
  },
): Promise<readonly GenerationRequest[] | null> {
  const { client, draft, composer, scope, frames, gap } = at;
  let read: Promise<AreaRoutes> | undefined;
  const routes: RoutesRead = () =>
    (read ??= areaRoutesOf(
      client,
      scope.anonymous?.value === true
        ? ANONYMOUS_PROMPTS_KEY
        : (scope.workspaceId?.value ?? undefined),
    ));
  const projectId = scope.projectId.value;
  const areas = await withAreaTexts(requests, client, draft, {
    routes,
    info: composer.info.value,
    projectId,
    gap,
  });
  return areas === null
    ? null
    : withDetailTexts(areas, client, draft, { frames, projectId, routes, gap });
}

/**
 * «Згенерувати» for the panel as it is now: one request goes as it is, a matrix as ONE row of the history, its first seed
 * shown in the seed field and `progress` saying how far it got. A matrix of more frames than a request holds asks once first (`question`, the count; a no is `declined`); that question is the only guard on a matrix's size. A press with no engine to run on sends nothing (`no-engine`), nor one with no
 * model installed (`no-model`). `around.assistant` says why the assistant cannot answer now (none: it may): a press with areas that would ask it
 * sends no call then and tells in one line what runs without it.
 */
export function useAct(
  composer: Composer,
  draft: ReturnType<typeof useDraftStore>,
  sender: Sender,
  around: {
    engine: ReturnType<typeof useEngineMissing>;
    assistant?: () => AssistantGap | null;
  },
) {
  const { engine, assistant = () => null } = around;
  const { client } = sender;
  const scope = useProjectScope();
  const frames = useFrameStore();
  const question = useActQuestion();

  const withTexts = (requests: readonly GenerationRequest[]) =>
    withAssistantTexts(requests, { client, draft, composer, scope, frames, gap: assistant });

  /** A matrix as ONE row of the history; the seed field shows the first seed, `progress` says how far it got. */
  async function sendAct(requests: readonly GenerationRequest[]): Promise<GenerateOutcome> {
    const { parts, outcome } = await runAct(requests, (request, collect) =>
      sender.send(request, false, collect),
    );
    sender.record('generate', parts);
    showFirstSeed(client, draft, parts);
    sender.progress.value = { sent: parts.length, total: requests.length };
    return outcome;
  }

  /** A mask of detail areas alone: the assistant writes each area's prompt, then the frame's own request goes with the painted areas, the strength and those prompts (no instruction is asked). */
  async function generateDetail(pass: DetailOnly): Promise<GenerateOutcome> {
    if (generationTarget(scope) === null) {
      return 'no-project';
    }
    if (engine.missing.value) {
      return 'no-engine';
    }
    if (sender.busy.value) {
      return 'failed';
    }
    // the pass draws on the model the panel shows, with the LoRAs it holds
    const shown = composer.info.value;
    const request = await detailOnlyRequest(
      client,
      pass,
      shown === undefined ? undefined : { id: shown.id, loras: draft.loras },
    );
    if (request === null) {
      return 'failed';
    }
    // the assistant writes each area's own prompt from its crop, then the pass goes at once (no stop between)
    const [written] = (await withTexts([request])) ?? [];
    return written === undefined ? 'declined' : sender.send(written, false);
  }

  async function generate(): Promise<GenerateOutcome> {
    const pass = detailOnlyOf(draft);
    if (pass !== null) {
      return generateDetail(pass);
    }
    const act = actNow(composer, scope, draft, sender.busy.value);
    if (typeof act === 'string') {
      return act;
    }
    // `no-engine`: nothing is sent; the caller says so and offers the install
    if (engine.missing.value) {
      return 'no-engine';
    }
    // more frames than a request holds: one question with the count, and nothing goes before «Запустити»
    const size = actSize(draft);
    if (needsQuestion(size) && !(await question.ask(size.frames))) {
      return 'declined';
    }
    const requests = await withTexts(act);
    if (requests === null) {
      return 'declined';
    }
    const [only] = requests;
    return requests.length === 1 && only !== undefined ? sender.send(only) : sendAct(requests);
  }

  /** Whether there is a project and a thread to send to. A PC with no model is ready too: its press answers `no-model` and offers the catalog. */
  const ready = computed(() => generationTarget(scope) !== null);

  /** The project a frame generated now goes to when the view has none of its own («Обране»): its name for the button's hint; null in a project's own view. */
  const borrowed = computed(() =>
    scope.projectId.value === null ? (generationTarget(scope)?.name ?? null) : null,
  );

  return { generate, ready, borrowed, question };
}
