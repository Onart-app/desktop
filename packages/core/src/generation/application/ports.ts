import type { ModelAdapter, ModelId, ResolvedFiles } from '@onart/contracts';

/** The model adapters of this studio by id; the composition root lists them statically. */
export interface AdapterRegistry {
  get(model: string): ModelAdapter | undefined;
  list(): readonly ModelAdapter[];
  /**
   * Whether the adapter's model only tests use (the stub); the wiring knows which. A procedure never runs on such a model while another
   * local one is registered (`procedureAdapter`). Absent: no model is a test model.
   */
  isTestModel?: ((adapter: ModelAdapter) => boolean) | undefined;
}

/** The random seeds of requests that name none. */
export interface SeedSource {
  /** A random 31-bit non-negative integer. */
  next(): number;
}

/** A chosen model file that is not on disk whole: what `generate.submit` is refused for. */
export interface MissingModelFile {
  /** The manifest role (`diffusion`, `textEncoder`, `vae`); for a procedure's file, the procedure's kind. */
  readonly role: string;
  /** The variant id the job would load; absent for a procedure's file, which has one. */
  readonly variant?: string;
  /** The file name the engine would look for. */
  readonly name: string;
}

/**
 * Which of a job's model files are missing: a cheap look (a stat and a size check, no hashing) over the
 * model roots. The server wires it over the catalog's locator; without it nothing checks. `model` is a model id, or a
 * post-processing procedure's kind (then `files` is empty: the studio's own list names the procedure's file).
 */
export type MissingFiles = (
  model: ModelId,
  files: ResolvedFiles,
) => Promise<readonly MissingModelFile[]>;
