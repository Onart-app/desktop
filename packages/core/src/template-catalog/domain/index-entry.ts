/** One template of the templates index (`index.json`), as far as the catalog reads it. */
export interface IndexEntry {
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  /** The display names of the models it uses, not files. */
  readonly models?: readonly string[];
  readonly date?: string;
  readonly openSource?: boolean;
  /** What the thumbnail is: `image` for every template of the index; the workflow's output is told by its nodes. */
  readonly mediaType?: string;
  /** The index's popularity counter. */
  readonly usage?: number;
}
