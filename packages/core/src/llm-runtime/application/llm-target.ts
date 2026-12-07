import type { Device, FitTier, LlmContext } from '@onart/contracts';

/** What the supervisor starts: one model with its projector, the context and the device. */
export interface LlmTarget {
  /** The installed id (what `llm.local.active` stores and `llm.json` records). */
  readonly id: string;
  /** Absolute path of the model. */
  readonly modelPath: string;
  /** Absolute path of its vision projector. */
  readonly projectorPath?: string | undefined;
  readonly context: LlmContext;
  readonly device: Device;
  /** How the model fits this PC (decides `-ngl all` against `--fit on`). */
  readonly fit: FitTier;
  /** «Частково»: the layers on the GPU (`-ngl N`); absent is «Авто». Never set on the CPU. */
  readonly layers?: number | undefined;
  /** The bytes the start loads: the model and its projector. Longer files get a longer start timeout. */
  readonly loadBytes: number;
}

/**
 * Whether `now` differs from the running `known` target only in what a place says: the projector and the layers on the card. Such a
 * change moves a loaded server at once; a change of the model, the context or the device only marks it stale.
 */
export const movesAtOnce = (known: LlmTarget, now: LlmTarget): boolean =>
  known.modelPath.toLowerCase() === now.modelPath.toLowerCase() &&
  known.context === now.context &&
  known.device === now.device &&
  (known.projectorPath?.toLowerCase() !== now.projectorPath?.toLowerCase() ||
    known.layers !== now.layers);

/** What identifies a target's process: files, context, device and layers (sampling is per request and never restarts). */
export const targetKey = (target: LlmTarget): string =>
  JSON.stringify([
    target.modelPath.toLowerCase(),
    target.projectorPath?.toLowerCase() ?? null,
    target.context,
    target.device,
    target.layers ?? null,
  ]);
