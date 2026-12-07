/**
 * The parts of the helper models a procedure's job carries: a helper a call names for one press is no pick, so the settings' pick
 * cannot table its parts, yet its job must find them (`unknown-part` otherwise). The job carries its helper from its submit on
 * (`PostProcessWork.helper`); a press tables it from the moment it chooses it until its job is queued. The pick never changes.
 */
import { HELD_POSTPROCESS_KINDS, isLocalPostProcess } from '@onart/contracts';
import { ACTIVE_JOB_STATES, kindOfTarget } from '@onart/core';

import type { ChosenRestorer, PartBuilders } from './memory-parts.ts';
import type { ChosenPart, JobRepository } from '@onart/core';
import type {
  EnginePostProcessKind,
  HelperKind,
  ModelId,
  PostProcessHelper,
} from '@onart/contracts';

/** A helper a procedure runs, with the procedure and the model whose engine runs it (none for a press whose job is not made yet). */
interface OneOffHelper {
  readonly kind: EnginePostProcessKind;
  readonly model: ModelId | undefined;
  readonly helper: ChosenRestorer;
}

/** The one-off helpers the memory tables parts for. */
export interface OneOffHelpers {
  /** The parts of the helpers the jobs not ended carry and of the presses not yet queued, each as its procedure names them. */
  parts(): ChosenPart[];
  /** The press's note: tables the helper chosen for `kind` (the helper kind) until its job is queued, then has the memory choose its parts again. A kind no procedure holds is left alone. */
  noteWith(choose: () => void): (kind: HelperKind, helper: PostProcessHelper) => void;
  /** Runs a press: its noted helper stays while it runs, and the job it makes carries the helper after. */
  during<T>(run: () => Promise<T>): Promise<T>;
}

/** The helpers the jobs not ended carry. */
const carriedBy = (jobs: Pick<JobRepository, 'list' | 'findRecord'>): OneOffHelper[] =>
  jobs.list({ states: ACTIVE_JOB_STATES }).flatMap((job) => {
    const record = jobs.findRecord(job.id);
    const work = record?.postprocess;
    if (record === undefined || work?.helper === undefined || isLocalPostProcess(work.kind)) {
      return [];
    }
    return [{ kind: work.kind, model: record.resolved.model, helper: { helper: work.helper } }];
  });

/** The helpers of the jobs not ended (`jobs`) and of the presses chosen but not queued, as parts of `builders`. */
export const makeOneOffHelpers = (
  jobs: Pick<JobRepository, 'list' | 'findRecord'>,
  builders: Pick<PartBuilders, 'postProcessParts'>,
): OneOffHelpers => {
  const noted = new Map<EnginePostProcessKind, ChosenRestorer>();
  let running = 0;
  return {
    parts: () => {
      const pressed = [...noted].map(([kind, helper]) => ({ kind, model: undefined, helper }));
      if (running === 0) noted.clear(); // every press has queued its job: the jobs carry the helpers now
      return [...carriedBy(jobs), ...pressed].flatMap(({ kind, model, helper }) =>
        builders.postProcessParts(kind, model, helper),
      );
    },
    noteWith: (choose) => (kind, helper) => {
      const held = HELD_POSTPROCESS_KINDS.find((one) => kindOfTarget(one) === kind);
      if (held !== undefined) {
        noted.set(held, { helper });
        choose();
      }
    },
    during: async (run) => {
      running += 1;
      try {
        return await run();
      } finally {
        running -= 1;
      }
    },
  };
};
