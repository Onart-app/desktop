import { w } from '../../shared/i18n/index.ts';
import { failureWordsOf } from './failure-words.ts';
import {
  engineMissing,
  fileLabelsText,
  modelFilesMissingText,
  roleWord,
  variantLabel,
} from '../../shared/lib/index.ts';

import type {
  EngineState,
  EnvironmentStatus,
  ModelInfo,
  InstallFailure,
  ModelTargetFiles,
} from '@onart/contracts';

/** The one format of a step count: «7 з 11». */
export const countOf = (index: number, total: number): string =>
  w().web.entities.environment.position(String(index), String(total));

/** One file of the chosen model that is not usable on disk. */
export interface MissingFile {
  role: string;
  name: string;
  bytes: number;
  /** The file is one the user placed in his folders: it cannot be fetched. */
  local: boolean;
  /** What names it to a person: its variant's label («INT4»), else its role («кодувальник тексту»). */
  label: string;
}

/** What stands between the engine and a frame: the engine's own states, `ready` when none does. */
export type EngineReadiness =
  | { kind: 'ready' }
  | { kind: 'engine-absent' }
  | { kind: 'engine-failed'; reason: string; failure: InstallFailure | undefined }
  | { kind: 'engine-installing'; index: number; total: number }
  | { kind: 'engine-starting' };

/** Whether a frame can be generated now and, if not, the first thing missing (the order of the kinds: the engine, the model, its files). */
export type Readiness =
  | EngineReadiness
  | { kind: 'no-model' }
  | { kind: 'files-missing'; files: MissingFile[]; bytes: number; local: boolean };

/** What the readiness is read from: plain data of the studio, gathered by the caller (an entity never imports its sibling). */
export interface ReadinessInput {
  /** The engine's install; `undefined` while it is not read yet (nothing is claimed then). */
  environment: EnvironmentStatus | undefined;
  /** The engine process, when the caller has it. */
  engine?: EngineState | undefined;
  /** Every image model; `undefined` while the list is not read yet, empty when there is none. */
  models: readonly ModelInfo[] | undefined;
  /** The chosen model. */
  model: ModelInfo | undefined;
  /** The chosen model's files, when the caller has the listing. */
  files?: ModelTargetFiles | undefined;
}

/** What the engine alone lacks: not installed, the install failed or runs, the process is starting; `ready` otherwise (also while the install is not read yet). */
export function engineReadiness(
  environment: EnvironmentStatus | undefined,
  engine?: EngineState,
): EngineReadiness {
  // a failed run on an engine the install record still stands for (a refused sync, a reload that failed) leaves it usable
  if (environment?.state === 'failed' && environment.version === undefined) {
    return { kind: 'engine-failed', reason: environment.reason, failure: environment.failure };
  }
  if (engineMissing(environment)) {
    return { kind: 'engine-absent' };
  }
  if (environment?.state === 'installing') {
    return { kind: 'engine-installing', index: environment.index, total: environment.total };
  }
  return engine === 'starting' ? { kind: 'engine-starting' } : { kind: 'ready' };
}

/** The files of the chosen variants that are not whole on disk (a variant nobody chose does not count; a damaged copy is not usable). */
function missingFilesOf(target: ModelTargetFiles): MissingFile[] {
  return target.files
    .filter(
      (file) =>
        (file.variant === undefined || file.variant.chosen) && file.status.state !== 'present',
    )
    .map((file) => ({
      role: file.role,
      name: file.name,
      bytes: file.bytes,
      label: file.variant === undefined ? roleWord(file.role) : variantLabel(file.variant),
      local: file.variant?.origin === 'local',
    }));
}

/**
 * Whether a frame can be generated now, and if not the first thing missing. The engine counts for a ComfyUI model only (the stub runs on
 * its own); a list with no model says so; the chosen model's files count when the caller has the listing. Every reader of readiness
 * (the empty gallery, the generate button, the model cell, the refusal, the engine section, the first-run wizard) reads this and draws it its own way.
 */
export function readinessOf(input: ReadinessInput): Readiness {
  const { environment, engine, models, model, files } = input;
  if (model?.engine === 'comfy') {
    const lacking = engineReadiness(environment, engine);
    if (lacking.kind !== 'ready') {
      return lacking;
    }
  }
  if (model === undefined && models?.length === 0) {
    return { kind: 'no-model' };
  }
  const missing = files === undefined ? [] : missingFilesOf(files);
  return missing.length === 0
    ? { kind: 'ready' }
    : {
        kind: 'files-missing',
        files: missing,
        bytes: missing.reduce((sum, file) => sum + file.bytes, 0),
        local: missing.every((file) => file.local),
      };
}

/** Whether the engine has nothing to run on: a send would queue on a stand-in and fail on its tile, so it is refused up front. */
export const noEngine = (readiness: Readiness): boolean =>
  readiness.kind === 'engine-absent' || readiness.kind === 'engine-failed';

/**
 * The words of a readiness where a screen has them already: {@link ENGINE_MISSING}, after a failed install with its typed cause when the studio named one
 * («Рушій не встановлено: Закінчилось місце на диску»; it says why Generate refuses), «Встановлення 4 з 10», «Бракує файлу моделі: INT4». Null for `ready` and for the state no screen words yet (`engine-starting`).
 */
export function readinessText(readiness: Readiness): string | null {
  switch (readiness.kind) {
    case 'engine-absent':
      return w().web.shared.lib.engineWords.engineMissing;
    case 'engine-failed': {
      const why = failureWordsOf(readiness.failure)?.why;
      return why == null
        ? w().web.shared.lib.engineWords.engineMissing
        : `${w().web.shared.lib.engineWords.engineMissing}: ${why}`;
    }
    case 'engine-installing':
      return readiness.index === 0
        ? w().web.entities.environment.installingBare
        : w().web.entities.environment.installingAt(countOf(readiness.index, readiness.total));
    case 'files-missing':
      return readiness.local
        ? w().web.shared.lib.engineWords.localFileGone
        : modelFilesMissingText(fileLabelsText(readiness.files.map((file) => file.label)));
    case 'no-model':
      return w().common.chooseModel;
    case 'ready':
    case 'engine-starting':
      return null;
  }
}
