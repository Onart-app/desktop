import { isGeneratedFrame, isLocalPostProcess } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import { useEngineMissingFor } from '../../entities/environment/index.ts';
import { PROCEDURE_KINDS, useRecordSubmit } from '../../entities/frame/index.ts';
import { offerWaiting } from '../../entities/memory/index.ts';
import { useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { allSettledBounded } from '../../shared/lib/index.ts';
import { EngineMissingRefused } from './frame-refusal.ts';

import type { FrameId, PostProcessKind, SubmitResult, UpscaleSize } from '@onart/contracts';
import type { SubmitPart } from '../../entities/frame/index.ts';

/** How many frames of a selection's procedure are being sent at once (a selection can be thousands). */
const SENDS_AT_ONCE = 8;

/**
 * The recorder of the work this feature submits («Деталізувати», the procedures): one row of the action history per submit, whose
 * redo may submit again and so offers a model that is not in memory like the first submit does. Call it in `setup`.
 */
export function useRecordWork() {
  const { client } = useStudioApi();
  return useRecordSubmit({
    anonymous: useScopeAnonymous(),
    onResubmit: (result) => {
      offerWaiting(result.waitingFor, client);
    },
  });
}

/** One `postprocess.run`, as the part of the row it is recorded in. */
type ProcedurePart = Extract<SubmitPart, { kind: 'postprocess' }>;

/**
 * The two steps both forms of the procedure share: `check` stops (an `ActRefused` in the toast's words) when a procedure that runs on an
 * engine has none to run on, reading the model of each frame (an installed engine fetches nothing); `send` queues one frame.
 */
function useProcedureSteps() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const engineMissing = useEngineMissingFor();
  return {
    async check(frameIds: readonly FrameId[], kind: PostProcessKind): Promise<void> {
      if (isLocalPostProcess(kind)) {
        return;
      }
      for (const id of frameIds) {
        const missing = await engineMissing(async () => {
          const frame = await queryClient.query(orpc.frames.get.queryOptions({ input: { id } }));
          return isGeneratedFrame(frame) ? frame.model : undefined;
        });
        if (missing) {
          throw new EngineMissingRefused();
        }
      }
    },
    async send(
      frameId: FrameId,
      kind: PostProcessKind,
      upscale?: UpscaleSize,
    ): Promise<ProcedurePart> {
      const request = { frameId, kind, ...(upscale === undefined ? {} : { upscale }) };
      return { kind: 'postprocess', request, result: await client.postprocess.run(request) };
    },
  };
}

/**
 * «Збільшити до 2048», «Збільшити…» (`upscale` with its `size`), «Вирізати фон» and «Вибілити фон» (`postprocess.run`) for the viewer, one frame: `(frameId, kind, size?)` queues the procedure,
 * offers the model it waits for and records the row of the history (its undo cancels the job and trashes the child frame, never a
 * frame the studio answered from its cache); resolves to the studio's answer, and rethrows a refusal for the caller to word: a
 * procedure that needs an engine that is not installed sends nothing and throws an `ActRefused` in the words of the missing engine.
 * Call it in `setup`.
 */
export function useRunProcedure(): (
  frameId: FrameId,
  kind: PostProcessKind,
  size?: UpscaleSize,
) => Promise<SubmitResult> {
  const { client } = useStudioApi();
  const record = useRecordWork();
  const steps = useProcedureSteps();
  return async (frameId, kind, size) => {
    await steps.check([frameId], kind);
    const part = await steps.send(frameId, kind, size);
    offerWaiting(part.result.waitingFor, client);
    record(PROCEDURE_KINDS[kind], [part]);
    return part.result;
  };
}

/**
 * The procedure over every frame of a selection, as one act: all frames are sent, the model they wait for is offered once, and the
 * ones that were queued are one row of the history, however many (a rerun's rule). A frame the studio refused does not stop the rest;
 * the first refusal is rethrown after the row is recorded, for the caller to word once. Call it in `setup`.
 */
export function useRunProcedures(): (
  frameIds: readonly FrameId[],
  kind: PostProcessKind,
  size?: UpscaleSize,
) => Promise<void> {
  const { client } = useStudioApi();
  const record = useRecordWork();
  const steps = useProcedureSteps();
  return async (frameIds, kind, size) => {
    await steps.check(frameIds, kind);
    const settled = await allSettledBounded(frameIds, SENDS_AT_ONCE, (id) =>
      steps.send(id, kind, size),
    );
    const parts = settled.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []));
    offerWaiting(
      parts.find((part) => part.result.waitingFor !== undefined)?.result.waitingFor,
      client,
    );
    record(PROCEDURE_KINDS[kind], parts);
    const refused = settled.find((one) => one.status === 'rejected');
    if (refused !== undefined) {
      throw refused.reason;
    }
  };
}
