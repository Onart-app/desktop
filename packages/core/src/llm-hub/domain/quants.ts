import { fitTier } from '@onart/contracts';

import type { GgufEntry, GgufFiles } from './files.ts';
import type { FitTier, LlmHubFile } from '@onart/contracts';

// Which quant the studio recommends, which projector it pairs, and how each fits this PC. Pure.

/** The context the catalog judges every quant at: the profiles' default, the one a fresh download runs at. */
export const HUB_CONTEXT = 8192;

/** The quants the studio prefers, best first: the recommended one is the first of these that fits the GPU. */
const RECOMMENDED_QUANTS: readonly string[] = ['Q6_K', 'Q5_K_M', 'Q4_K_M', 'UD-Q4_K_XL', 'Q4_0'];

/** The projector precisions the studio prefers, best first. */
const PROJECTOR_PRECISIONS: readonly string[] = ['F16', 'BF16', 'Q8_0', 'F32'];

/** The rank of a projector: its place in the precision list, then last. */
const projectorRank = (entry: GgufEntry): number => {
  const at = PROJECTOR_PRECISIONS.indexOf(entry.label.toUpperCase());
  return at === -1 ? PROJECTOR_PRECISIONS.length : at;
};

/** Projectors in the order the studio prefers them (F16 first); the smaller of two equals goes first. */
function byProjectorRank(projectors: readonly GgufEntry[]): GgufEntry[] {
  return [...projectors].sort((a, b) => projectorRank(a) - projectorRank(b) || a.bytes - b.bytes);
}

/** The projector the studio pairs with a model: `F16` > `BF16` > `Q8_0` > `F32`, else the smallest; none when the repo has none. */
export function pickProjector(projectors: readonly GgufEntry[]): GgufEntry | undefined {
  return byProjectorRank(projectors)[0];
}

/** The runnable quants (not split) of a repo, smallest first. */
function runnable(models: readonly GgufEntry[]): GgufEntry[] {
  return models.filter((one) => one.split !== true).sort((a, b) => a.bytes - b.bytes);
}

/**
 * The quant whose header the filler reads for the repo: the first of {@link RECOMMENDED_QUANTS} the repo has,
 * else its smallest runnable quant. Chosen without a fit judgement, because the judgement needs this header. The
 * attention shape is the same for every quant of a repo, so one header serves them all.
 */
export function headerCandidate(models: readonly GgufEntry[]): GgufEntry | undefined {
  const files = runnable(models);
  for (const label of RECOMMENDED_QUANTS) {
    const found = files.find((one) => one.label.toUpperCase() === label.toUpperCase());
    if (found !== undefined) {
      return found;
    }
  }
  return files[0];
}

/** What a quant is judged against. */
export interface JudgeEnv {
  /** The GPU's total memory in MiB; null with no reading (every fit is then `unknown`). */
  readonly gpuTotalMb: number | null;
  /** The PC's RAM in MiB; null counts as no spill room. */
  readonly ramTotalMb: number | null;
  /** The memory a model of `modelBytes` with a projector of `projectorBytes` needs at {@link HUB_CONTEXT}, in MiB. */
  readonly needMb: (modelBytes: number, projectorBytes: number) => number;
}

/** A file of the catalog before it is given a local state. */
export type JudgedFile = Omit<LlmHubFile, 'state'>;

/** A repo's files with their fit, and the verdicts the row shows. */
export interface JudgedQuants {
  /** The quants, largest first. */
  readonly quants: readonly JudgedFile[];
  /** The projectors, the studio's pick first (it is the one marked `recommended`). */
  readonly projectors: readonly JudgedFile[];
  /** The quant a download button gets: the first preferred quant that fits the GPU; none when no preferred quant does. */
  readonly recommended?: JudgedFile;
  /** The smallest runnable quant, kept when none is recommended: the size the row can still show beside «choose a quant». */
  readonly smallest?: JudgedFile;
  /** The repo's fit: the recommended quant's, else the smallest runnable quant's (the best the PC can do), else `unknown`. */
  readonly fit: FitTier;
}

const entryOf = (entry: GgufEntry): JudgedFile => ({
  path: entry.path,
  label: entry.label,
  role: entry.role,
  bytes: entry.bytes,
  sha256: entry.sha256,
  ...(entry.parts === undefined ? {} : { parts: [...entry.parts] }),
  ...(entry.split === true ? { split: true as const } : {}),
});

/**
 * Judges every file of a repo: each runnable quant gets the memory it needs with the studio's projector and its
 * tier; a split file gets neither. A tier of `unknown` (no GPU reading) is kept so the SPA draws no mark.
 */
export function judgeQuants(files: GgufFiles, env: JudgeEnv): JudgedQuants {
  const sorted = byProjectorRank(files.projectors);
  const projector = sorted[0];
  const projectorBytes = projector?.bytes ?? 0;
  const judged = files.models
    .map((model): JudgedFile => {
      if (model.split === true) {
        return entryOf(model);
      }
      const needMb = Math.ceil(env.needMb(model.bytes, projectorBytes));
      return {
        ...entryOf(model),
        needMb,
        fit: fitTier({ needMb, gpuTotalMb: env.gpuTotalMb, ramTotalMb: env.ramTotalMb }),
      };
    })
    .sort((a, b) => b.bytes - a.bytes || a.label.localeCompare(b.label));

  const fitting = (label: string): JudgedFile | undefined =>
    judged
      .filter((one) => one.split !== true && one.label.toUpperCase() === label.toUpperCase())
      .reverse()
      .find((one) => one.fit === 'full');
  let recommended: JudgedFile | undefined;
  for (const label of RECOMMENDED_QUANTS) {
    recommended = fitting(label);
    if (recommended !== undefined) {
      break;
    }
  }
  const smallest = judged.filter((one) => one.split !== true).at(-1);
  const marked = judged.map((one) =>
    one === recommended ? { ...one, recommended: true as const } : one,
  );
  return {
    quants: marked,
    projectors: sorted.map((one) => ({
      ...entryOf(one),
      ...(one === projector ? { recommended: true as const } : {}),
    })),
    ...(recommended === undefined
      ? {}
      : { recommended: { ...recommended, recommended: true as const } }),
    ...(recommended === undefined && smallest !== undefined ? { smallest } : {}),
    fit: recommended?.fit ?? smallest?.fit ?? 'unknown',
  };
}
