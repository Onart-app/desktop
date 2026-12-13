/** One image-model file the studio downloaded: its sha256, its path under the models folder (`/` between segments) and its size. */
export interface ModelOrigin {
  readonly sha256: string;
  readonly path: string;
  readonly bytes: number;
}

/**
 * The record of finished downloads of image-model files (infra: the `model_origins` table): the one proof that a file is the studio's
 * own, which the uninstaller reads. A file has one row, by its sha256 and path.
 */
export interface ModelOriginStore {
  all(): readonly ModelOrigin[];
  /** Writes the row of a file that landed; a row the same path had before (an older file it replaced) ends. */
  put(origin: ModelOrigin): void;
  /** Ends the rows of the file at `path` (the match ignores case, as the file system does); none is no error. */
  remove(path: string): void;
}
