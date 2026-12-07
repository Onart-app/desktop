import type { HelperKind, HelperReason, HelperRunner, HelperSource } from '@onart/contracts';

/**
 * How a file is fetched. `url` is a direct address (a GitHub release asset or a Hugging Face file) with the size and hash the source
 * promises; `gitBlob` stands in for the hash where a source gives none but git's blob id (a GitHub tree, a Hugging Face file that is
 * no LFS object). `repo` is a Hugging Face file the download plan resolves at its commit when asked (a listing carries no sizes).
 */
export type HelperFetch =
  | {
      readonly url: string;
      readonly bytes: number;
      readonly sha256?: string | undefined;
      readonly gitBlob?: string | undefined;
    }
  | { readonly repo: string; readonly path: string };

/** A file an entry needs beside its primary one: the role its runner names it by, its name under the role's folder, and its pinned fetch. */
export interface HelperCompanionEntry {
  readonly role: string;
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly fetch: HelperFetch;
}

/**
 * What one source says of one file, before the rows merge them: the seed, OpenModelDB's list, a Hugging Face repo, a GitHub tree.
 * `file` is the name the weights have in the primary folder of the entry's runner (the kind's folder where the runner reads one file;
 * a path of `/` segments for a file a repo keeps in a folder of its own).
 */
export interface HelperEntry {
  readonly kind: HelperKind;
  readonly file: string;
  /** What runs the file, where the kind's rule by name would not say (a model of several files): the runner table gives its folders. */
  readonly runner?: HelperRunner | undefined;
  /** The files beside the primary one (SeedVR2's VAE), each pinned; the row is installed only when every one is placed. */
  readonly companions?: readonly HelperCompanionEntry[] | undefined;
  readonly name: string;
  readonly source: HelperSource;
  readonly author?: string | undefined;
  readonly license?: string | undefined;
  readonly architecture?: string | undefined;
  readonly scale?: number | undefined;
  readonly tags: readonly string[];
  /** An ISO date or time as the source writes it. */
  readonly date?: string | undefined;
  readonly description?: string | undefined;
  readonly bytes?: number | undefined;
  readonly sha256?: string | undefined;
  readonly page?: string | undefined;
  /** The examples the source lists, the first few: a pair (`before` the input, `after` the result) or a single picture; addresses the studio fetches itself. */
  readonly pictures?: readonly HelperEntryPicture[] | undefined;
  /** Absent: no direct file (a drive link, an ONNX file only): the row is its reason and the page. */
  readonly fetch?: HelperFetch | undefined;
  readonly reason?: HelperReason | undefined;
  readonly detail?: string | undefined;
  /** The working room in MiB a job on this file asks of the gate beyond its weights (see `HelperRow.activationMb`). */
  readonly activationMb?: number | undefined;
  /** The seed marks the one entry of a kind the studio runs on a clean PC (a mark, never a choice). */
  readonly crown?: true | undefined;
  /** The seed recommends this entry without making it the kind's default (see `HelperRow.advised`); a `crown` entry is advised already. */
  readonly advised?: true | undefined;
  /** The Hugging Face repo the entry comes from is gated: its row is listed, its download locked until a token is stored. */
  readonly gated?: true | undefined;
}

/** A weight file found in a kind's folder of a model root. */
export interface LocalHelperFile {
  readonly kind: HelperKind;
  /** The folder under the root the file lies in, where it is not the kind's (a model of several files); absent: the kind's folder. */
  readonly folder?: string | undefined;
  /** The path under that folder, `/` between segments. */
  readonly file: string;
  readonly root: string;
  /** The root is another tool's (Comfy Desktop's): used where it is, never written. */
  readonly readOnly: boolean;
  readonly bytes: number;
  /** The file's sha256 when the hash cache knows it; scanning never reads a file to learn it. */
  readonly sha256?: string | undefined;
}

/** One example picture of a model: the result (`after`), the input it was made from when the source gives a pair, and the source's caption. */
export interface HelperEntryPicture {
  readonly after: string;
  readonly before?: string | undefined;
  readonly caption?: string | undefined;
}
