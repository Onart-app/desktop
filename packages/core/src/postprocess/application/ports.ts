import type { Ground, HelperId, HelperKind, PostProcessHelper } from '@onart/contracts';

/**
 * The pixel steps of the local procedures: they work on a picture's bytes on the CPU, with no engine and no
 * model (infra: sharp). Never touch a file: the caller reads the source and files the result.
 */
export interface PixelSteps {
  /** The build of the steps (the sidecar's `engineVersion` for a frame they made). */
  readonly version: string;
  /**
   * The picture's ground: `white` when most of its outer ring is near white (the same reading a frame is filed with).
   * @throws {AppError} `INTERNAL` when the bytes cannot be decoded.
   */
  ground(source: Uint8Array): Promise<Ground>;
  /**
   * `whiten`: every near-white pixel becomes pure `#FFFFFF`, and the picture is flattened onto white, so the result is
   * an opaque PNG of the source's size.
   * @throws {AppError} `INTERNAL` when the bytes cannot be decoded.
   */
  whiten(source: Uint8Array): Promise<Uint8Array>;
}

/** The helper model a press runs, as the studio chooses it (`ChooseHelper`). */
export interface HelperChoice {
  /** What the job stores and the engine runs: the file, its runner, name, content hash and working room. */
  readonly helper: PostProcessHelper;
  /** The kind's default (today's model): the frame key says nothing of it, so the child an earlier press made answers. */
  readonly byDefault: boolean;
}

/**
 * The helper model of a kind for one press: the user's pick (`settings.helpers`) or, when `row` names one, that row for this call
 * only. Its file is hashed once if no hash is known (a hand-placed file is its content). `undefined` when the studio has no
 * model for the kind at all.
 * @throws {AppError} `CONFLICT` (`model-files`) when `row` names a file that is not on this PC; `NOT_FOUND` for an unknown row.
 */
export type ChooseHelper = (kind: HelperKind, row?: HelperId) => Promise<HelperChoice | undefined>;
