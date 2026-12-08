import { areaRouteOf } from '@onart/contracts';

import { maskHasEdits } from '../../entities/frame/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { errorCode } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { errorToast, helperBusy } from './error-text.ts';
import {
  beginHelperCall,
  endHelperCall,
  helperCancelled,
  helperCancelledText,
  helperLanguage,
  helperLoras,
  helperNote,
  helperPictures,
  helperSamplingOf,
} from './helper-task.ts';

import type {
  AreaKind,
  GenerationRequest,
  ModelInfo,
  ProjectId,
  PromptAreaKind,
  PromptWorkspaceKey,
} from '@onart/contracts';
import type { MaskRef } from '../../entities/frame/index.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { AssistantGap } from './assistant-gap.ts';
import type { useDraftStore } from './draft-store.ts';
import type { ErrorToast } from './error-text.ts';

/** Which area kinds the assistant writes the prompt of when the area has no text and no «Задум»: the profile's switches in force. */
export type AreaRoutes = Partial<Record<AreaKind, boolean>>;

/** The routes of the profile the workspace (or the anonymous session) uses, read from the studio once per press. */
export type RoutesRead = () => Promise<AreaRoutes>;

/**
 * The switches of the profile `workspace` uses (`settings.prompts`, defaults filled in); none when the studio does not answer, so the press
 * goes on with the kinds' own defaults.
 */
export async function areaRoutesOf(
  client: StudioClient,
  workspace: PromptWorkspaceKey | undefined,
): Promise<AreaRoutes> {
  try {
    const texts = await client.settings.prompts(
      workspace === undefined ? undefined : { workspace },
    );
    return texts.routes;
  } catch {
    // the read only tells which kinds ask the assistant: a studio that does not answer sends the defaults, and the press goes on
    return {};
  }
}

/** What writing an area's prompt came to: the text, the press going on with the ready text (the toast said why), or the press stopped. */
type AreaWriting =
  { kind: 'written'; positive: string } | { kind: 'without' } | { kind: 'stopped' };

/** The reason a failed writing is worded with, by the studio's code; `fallback` words any other failure. */
export function assistantFailure(error: unknown, fallback: string): ErrorToast {
  const words = w().web.features.compose;
  switch (errorCode(error)) {
    case 'LLM_NO_VISION':
      return { text: words.describe.noVision, failed: true };
    case 'LLM_BAD_OUTPUT':
      return { text: words.describe.badAnswer, failed: true };
    default:
      return errorToast(error, fallback);
  }
}

/** What the assistant writes an area's prompt for. */
interface AreaWriteOf {
  kind: PromptAreaKind;
  info: ModelInfo | undefined;
  projectId: ProjectId | null;
  /** Why the assistant cannot answer now, when the panel already knows: nothing is sent then. */
  gap: AssistantGap | null;
}

/** Tells that the press goes with the ready text, and why. */
function withoutAssistant(why: ErrorToast): AreaWriting {
  showToast({ text: w().web.features.compose.areaWrite.without(why.text), failed: why.failed });
  return { kind: 'without' };
}

/**
 * Has the assistant write the prompt of one area kind from the base picture and its painted area (`prompt.correct` with `areaKind`: `edit`
 * runs the area mode's text, `remove` the remove mode's), shown as the helper's other calls are (✦ lit while it waits and writes). The
 * «Задум», when the draft has one, goes along as the brief. An absent, off or blind assistant, a failure or an empty answer sends the ready
 * text (`without`, the toast says which); only a busy assistant or a call the user took off the queue stops the press.
 */
async function writeAreaPrompt(
  client: StudioClient,
  draft: ReturnType<typeof useDraftStore>,
  { kind, info, projectId, gap }: AreaWriteOf,
): Promise<AreaWriting> {
  if (gap !== null) {
    // the press goes on without what it asked for: the bell keeps the line, whatever the cause
    return withoutAssistant({ text: gap.text, failed: true });
  }
  if (draft.helperBusy) {
    showToast({ text: helperBusy() });
    return { kind: 'stopped' };
  }
  const panel = draft.pinned();
  const taskId = beginHelperCall(panel);
  const brief = draft.idea.trim();
  try {
    const answer = await client.prompt.correct({
      positive: '',
      areaKind: kind,
      ...(brief === '' ? {} : { instruction: brief }),
      taskId,
      ...(projectId === null ? {} : { projectId }),
      ...helperLoras(draft),
      ...helperLanguage(),
      ...helperPictures(draft, info),
      ...helperSamplingOf(draft),
    });
    if (answer.blind === true) {
      return withoutAssistant({ text: helperNote({ blind: true }), failed: true });
    }
    const positive = answer.positive.trim();
    return positive === ''
      ? withoutAssistant({ text: w().web.features.compose.describe.badAnswer, failed: true })
      : { kind: 'written', positive };
  } catch (error) {
    if (helperCancelled(error)) {
      showToast({ text: helperCancelledText() });
      return { kind: 'stopped' };
    }
    return withoutAssistant(assistantFailure(error, w().web.features.compose.areaWrite.failed));
  } finally {
    endHelperCall(panel);
  }
}

/** The request with the written text in the kind's own place: the prompt of the area edit, the text of the remove areas. */
function withWritten(
  request: GenerationRequest,
  kind: PromptAreaKind,
  prompt: string,
): GenerationRequest {
  return kind === 'edit' ? { ...request, prompt } : { ...request, remove: { prompt } };
}

/** The text the person typed for a kind: the request's prompt for the area edit, the remove areas' own text for remove. */
const typedOf = (request: GenerationRequest, kind: PromptAreaKind): string =>
  kind === 'edit' ? request.prompt : (request.remove?.prompt ?? '');

/** The area kinds of the act's mask whose prompts the press may need written: remove areas, then the area edit. */
function kindsOf(request: GenerationRequest, mask: MaskRef): PromptAreaKind[] {
  return [
    ...(request.remove === undefined ? [] : (['remove'] as const)),
    ...(maskHasEdits(mask) ? (['edit'] as const) : []),
  ];
}

/**
 * The first half of a press with painted areas: each remove and fix kind follows `areaRouteOf`. A text he typed goes as it is, a «Задум» or
 * the kind's switch has the assistant write it (`writeAreaPrompt`) into the requests of the act (all of a matrix take the same text), and
 * the ready text stands where the route says so or the assistant could not write. Detail areas have their own writing (`writeDetailPrompts`).
 * Null where the press stopped.
 */
export async function withAreaTexts(
  act: readonly GenerationRequest[],
  client: StudioClient,
  draft: ReturnType<typeof useDraftStore>,
  at: {
    routes: RoutesRead;
    info: ModelInfo | undefined;
    projectId: ProjectId | null;
    gap: () => AssistantGap | null;
  },
): Promise<readonly GenerationRequest[] | null> {
  const [first] = act;
  const { mask } = draft;
  if (first?.mask === undefined || mask == null) {
    return act;
  }
  let current = act;
  for (const kind of kindsOf(first, mask)) {
    const typed = typedOf(first, kind);
    // the switches are read only where no text was typed: a press with every text typed asks the studio nothing
    if (typed.trim() !== '') {
      continue;
    }
    const route = areaRouteOf(await at.routes(), kind, { prompt: typed, idea: draft.idea });
    if (route !== 'assistant') {
      continue;
    }
    const written = await writeAreaPrompt(client, draft, {
      kind,
      info: at.info,
      projectId: at.projectId,
      gap: at.gap(),
    });
    if (written.kind === 'stopped') {
      return null;
    }
    if (written.kind === 'written') {
      current = current.map((request) => withWritten(request, kind, written.positive));
    }
  }
  return current;
}
