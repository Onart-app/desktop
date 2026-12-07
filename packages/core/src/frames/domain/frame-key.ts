import { createHash } from 'node:crypto';

import { canonicalJson, imageHashes } from '@onart/contracts';

import type { ResolvedJob } from '@onart/contracts';

/**
 * The frame key: sha256 of the canonical JSON of everything that changes
 * the picture — model, adapter version (with the engine lock id), mode, resolved prompt and
 * negative, seed, size, steps, cfg, sampler, scheduler, strength,
 * transparency, the hashes of refs / init / mask, the detail pass (strength and boxes) when there is one, the layout boxes when there are some, the area feather where it is below the default, the LoRAs' hashes and strengths in order (with the mark of one applied with its
 * encoder half: another graph, another picture; absent otherwise, so every other LoRA keeps the key it always had),
 * the sha256 of every model file the graph loads (`job.files`: the content is the identity, so a
 * re-pinned file or another quant never hits an old picture), and the parent frame.
 * The profile is not hashed on its own: its effect is in size, steps and cfg. Pure; a
 * hash of text is computation, not I/O.
 */
export const frameKey = (job: ResolvedJob): string =>
  createHash('sha256')
    .update(
      canonicalJson({
        model: job.model,
        adapterVersion: job.adapterVersion,
        mode: job.mode,
        promptResolved: job.promptResolved,
        negative: job.negative,
        seed: job.seed,
        width: job.width,
        height: job.height,
        steps: job.steps,
        cfg: job.cfg,
        sampler: job.sampler,
        scheduler: job.scheduler,
        // only what departs from the knob's own default, absent otherwise: a frame made before knobs keeps its key
        params: job.params,
        strength: job.strength,
        transparent: job.transparent,
        refs: job.refs.map((ref) => ref.sha256),
        init: job.init?.sha256,
        mask: job.mask?.sha256,
        // the detail pass's strength and boxes, absent when the job has none: a frame made before detail areas keeps its key
        detail: job.detail,
        // the remove pass's text and whether edit areas follow it, absent when the job has none: a frame made before it keeps its key
        remove: job.remove,
        // the layout boxes, absent when the job has none: a frame made before boxes keeps its key
        boxes: job.boxes,
        // the feather of the edit and remove passes where their smallest area is small, absent when every area is large: a job of large areas keeps its key
        feather: job.feather,
        // by name, absent when the job named no input: a frame made before named inputs keeps its key
        images: imageHashes(job.images),
        loras: job.loras.map((lora) => ({
          sha256: lora.sha256,
          strength: lora.strength,
          encoder: lora.encoder,
        })),
        // absent on a stub job: `canonicalJson` drops `undefined`, so a stub's key is the one it always had
        files:
          job.files === undefined
            ? undefined
            : Object.fromEntries(
                Object.entries(job.files).map(([role, file]) => [role, file.sha256]),
              ),
        parentId: job.parentId ?? null,
      }),
    )
    .digest('hex');

/**
 * The sha256 of each file a helper model has beside its primary one, by role: what the key and the sidecar name for a model of several
 * files. `undefined` for a model of one file (or none), so nothing of it is written.
 */
export const helperFilesOf = (
  helper:
    | { readonly companions?: Readonly<Record<string, { readonly sha256: string }>> | undefined }
    | undefined,
): Record<string, string> | undefined => {
  const companions = Object.entries(helper?.companions ?? {});
  return companions.length === 0
    ? undefined
    : Object.fromEntries(companions.map(([role, { sha256 }]) => [role, sha256]));
};

/** What decides the picture a post-processing procedure makes from one source image. */
interface PostProcessKeyInput {
  /** The procedure, e.g. `upscale-2048`; `upscale` is hashed under this name too (the same procedure of a chosen size). */
  readonly kind: string;
  /** The procedure's own version: bumped when its graph changes, so old children are not reused. */
  readonly version: number;
  /** The engine's lock id, as in an adapter version: it names a line the project moves on purpose, so an engine update keeps the key. */
  readonly engineLock: string;
  /** sha256 of the source PNG. */
  readonly sourceSha256: string;
  /**
   * sha256 of the helper model's content, only when it is not the kind's default: the key has always meant that model, so a press
   * with it adds nothing and an old child answers. A hand-placed file is its hash (the content is the identity).
   */
  readonly helper?: string | undefined;
  /** The sha256 of each file the helper has beside its primary one, by role: only for a model of several files, so a single-file key never names it. */
  readonly helperFiles?: Readonly<Record<string, string>> | undefined;
  /** The size the result ends at, only when it is not the 2048 plan of this source (what `upscale-2048` has always made). */
  readonly target?: { readonly width: number; readonly height: number } | undefined;
  /** `false` only when the upscale runs with no degrid; absent for the notch the key has always meant. */
  readonly degrid?: false | undefined;
}

/**
 * The key of a post-processed frame: sha256 of the canonical JSON of the procedure,
 * its version, the engine lock and the source's content hash, plus what departs from the default the key has always meant
 * (`helper`, `target`, `degrid`; `canonicalJson` drops the rest, so a default press keeps its key byte for byte). It can never
 * equal a generation's `frameKey` (different fields), and a source with the same bytes anywhere in
 * the project hits the same child.
 */
export const postProcessKey = (input: PostProcessKeyInput): string =>
  createHash('sha256')
    .update(
      canonicalJson({
        postprocess: input.kind === 'upscale' ? 'upscale-2048' : input.kind,
        version: input.version,
        engineLock: input.engineLock,
        source: input.sourceSha256,
        helper: input.helper,
        helperFiles: input.helperFiles,
        target:
          input.target === undefined
            ? undefined
            : { width: input.target.width, height: input.target.height },
        degrid: input.degrid,
      }),
    )
    .digest('hex');
