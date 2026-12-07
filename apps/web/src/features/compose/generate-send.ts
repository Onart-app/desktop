import { computed, ref } from 'vue';

import { noEngine, useEngineMissingFor } from '../../entities/environment/index.ts';
import { submitNoteText, useRecordSubmit } from '../../entities/frame/index.ts';
import { offerWaiting } from '../../entities/memory/index.ts';
import {
  missingModelFiles,
  onlyLocalFiles,
  useMissingLabel,
} from '../../entities/model-files/index.ts';
import { useScopeAnonymous } from '../../entities/project/index.ts';
import { useDiffusionView } from '../../entities/diffusion/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { quiet } from './draft-burst.ts';
import { noteUnanswered } from '../../shared/api/index.ts';
import { engineRefusal, errorToast, lostBackend } from './error-text.ts';
import { useReadiness } from './readiness.ts';
import { w } from '../../shared/i18n/index.ts';

import type { SubmitPart } from '../../entities/frame/index.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { Composer } from './composer.ts';
import type { useDraftStore } from './draft-store.ts';
import type { GenerationRequest, JobId, SubmitResult } from '@onart/contracts';

/** What a press of «Згенерувати» did. */
export type GenerateOutcome =
  | 'sent'
  | 'partial'
  | 'empty'
  | 'no-project'
  | 'no-engine'
  | 'no-model'
  | 'engine-installing'
  | 'model-files'
  | 'declined'
  | 'failed';

/** How far a matrix or a rerun got when a chosen model file was missing for one of its requests: `sent` of `total` went (`partial`). */
interface ActProgress {
  sent: number;
  total: number;
}

/**
 * The studio's `CONFLICT` `model-files` refusal of a submit: `note(error)` resolves true when `error` is that refusal, and then
 * `missing` names the variants of the files («INT4», «BF16, INT4») by the file listing (the cached one, else fetched; «Моделі» is usually
 * not opened in this page load), else by the files' roles; empty until one; `local` is whether every file it names is one of his own. The refusal also turns the «Моделі зображень» section's
 * «Лише встановлені» toggle off and closes an open model card, so the section the toast's button opens shows the whole list, where the model with the missing file stands.
 */
function useModelFilesRefusal() {
  const diffusion = useDiffusionView();
  const missing = ref('');
  const local = ref(false);
  const label = useMissingLabel();
  async function note(error: unknown): Promise<boolean> {
    const refused = missingModelFiles(error);
    if (refused === null) {
      return false;
    }
    diffusion.showWhole();
    local.value = onlyLocalFiles(refused);
    missing.value = await label(refused);
    return true;
  }
  return { missing, local, note };
}

/** The row of the action history for what `generate.submit` queued: its undo cancels the jobs and trashes the finished frames, its redo submits the cancelled again. */
function useRecordGenerated(client: StudioClient) {
  return useRecordSubmit({
    anonymous: useScopeAnonymous(),
    onResubmit: (result) => {
      offerWaiting(result.waitingFor, client);
    },
  });
}

/**
 * What the answer of a submit tells beyond its jobs: a model not in memory (the jobs wait and the offer toast says how to load it),
 * a file the engine reads itself while the job runs (`ownReads`) and a request the studio bent (`warnings`).
 */
function noteSubmitted(result: SubmitResult, client: StudioClient): void {
  offerWaiting(result.waitingFor, client);
  const text = submitNoteText(result);
  if (text !== undefined) {
    showToast({ text });
  }
}

/**
 * Whether a ComfyUI model has nothing to run on until the engine is installed; the stub model does. `missing` reads the
 * panel's model; `unless(send)` is the `send` of a frame's rerun that stops on `no-engine` when the engine of the request's own model
 * is not installed, the same check read from the frame's model instead of the panel's.
 */
export function useEngineMissing(composer: Composer) {
  const missingFor = useEngineMissingFor();
  const readiness = useReadiness(composer);
  return {
    missing: computed(() => noEngine(readiness.value)),
    unless:
      (send: (request: GenerationRequest) => Promise<GenerateOutcome>) =>
      async (request: GenerationRequest): Promise<GenerateOutcome> =>
        (await missingFor(() => request.model)) ? 'no-engine' : send(request),
  };
}

/** After a send, a random seed field shows the seed the studio drew (read from the first job), so a good one can be locked with one click. */
async function showLastSeed(
  client: StudioClient,
  draft: ReturnType<typeof useDraftStore>,
  jobId: JobId,
): Promise<void> {
  const fixed = (): boolean => draft.seedFixed;
  if (fixed()) {
    return;
  }
  try {
    const job = await client.jobs.get({ id: jobId });
    if (!fixed()) {
      quiet(() => {
        draft.seed = String(job.seed);
      });
    }
  } catch {
    // the seed field simply keeps what it showed
  }
}

/** Shows the seed of the first job `parts` queued: a part the cache answered has none. */
export function showFirstSeed(
  client: StudioClient,
  draft: ReturnType<typeof useDraftStore>,
  parts: readonly SubmitPart[],
): void {
  const first = parts.flatMap((part) => part.result.jobIds)[0];
  if (first !== undefined) {
    void showLastSeed(client, draft, first);
  }
}

/** The refusals of a door that stop a send for good, as the outcome that words them. */
const REFUSED_OUTCOME = {
  'engine-missing': 'no-engine',
  'engine-installing': 'engine-installing',
} as const;

/**
 * The one send of `generate.submit` the panel's press, a matrix and a rerun share. `send(request, showSeed, collect)` queues the
 * request, then shows the drawn seed (`showSeed`: not for a frame's «Згенерувати ще раз», which leaves the panel alone); what was
 * sent is a row of the history, or, with `collect` (a matrix, the rerun of several frames), a part of the one row the caller adds.
 * It answers the outcome of the press: a refusal of the studio is worded by the caller from it (`no-engine`, `engine-installing`,
 * `model-files` with `missing` naming the files), any other failure is toasted here and is `failed`. `progress` says how far a
 * series got when a refusal stopped it.
 */
export function useSend(client: StudioClient, draft: ReturnType<typeof useDraftStore>) {
  const refusal = useModelFilesRefusal();
  const record = useRecordGenerated(client);
  const busy = ref(false);
  const progress = ref<ActProgress>({ sent: 0, total: 0 });

  async function send(
    request: GenerationRequest,
    showSeed = true,
    collect?: SubmitPart[],
  ): Promise<GenerateOutcome> {
    busy.value = true;
    try {
      const result = await client.generate.submit(request);
      noteSubmitted(result, client);
      const part: SubmitPart = { kind: 'generate', request, result };
      if (collect === undefined) {
        record('generate', [part]);
      } else {
        collect.push(part);
      }
      if (showSeed) {
        showFirstSeed(client, draft, [part]);
      }
      return 'sent';
    } catch (error) {
      if (await refusal.note(error)) {
        return 'model-files';
      }
      const refused = engineRefusal(error);
      if (refused !== null) {
        return REFUSED_OUTCOME[refused];
      }
      if (lostBackend(error)) {
        // the call never arrived: the button says so until the studio answers again
        noteUnanswered();
      }
      showToast(errorToast(error, w().web.features.compose.generateFailed));
      return 'failed';
    } finally {
      busy.value = false;
    }
  }

  return { client, send, record, busy, progress, missing: refusal.missing, local: refusal.local };
}

/** What `useSend` gives. */
export type Sender = ReturnType<typeof useSend>;
