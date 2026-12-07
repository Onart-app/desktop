/** One file of a Hugging Face repo as the API lists it. `bytes` and `sha256` (the LFS oid) come with the repo call, not the list. */
export interface HubSiblingRaw {
  /** The path inside the repo (`rfilename`). */
  readonly path: string;
  readonly bytes?: number;
  /** The LFS sha256 as lowercase hex. */
  readonly sha256?: string;
  /** The git blob id (sha1 of "blob", the size, a NUL byte and the bytes): the only check of a file that is no LFS object (a small weight file), and so of a download with no sha256. */
  readonly blobId?: string;
  /** The base model the file was made for, when the source says so per file (a Civitai version's `baseModel`); Hugging Face files name none. */
  readonly base?: string;
}

/** One widget example of a card: the prompt (`text`, often `-`) and the picture's URL. */
export interface HubWidgetRaw {
  readonly prompt?: string;
  readonly image?: string;
}

/**
 * A Hugging Face model repo as core reads it: the fields of the API's answer that the hub uses, already shaped by
 * the client (infra parses the API's JSON at its boundary). A plain type, not a contract: it never leaves the server.
 */
export interface HubRepoRaw {
  /** `<owner>/<repo>`. */
  readonly id: string;
  readonly author: string;
  /** The name to show when the id does not carry one (a Civitai model's name; its repo id is `civitai/<number>`); absent: the id's repo part. */
  readonly title?: string;
  readonly likes: number;
  readonly downloads: number;
  /** An ISO date as HF writes it. */
  readonly createdAt?: string;
  readonly lastModified?: string;
  readonly tags: readonly string[];
  /** Gated or private: the studio has no token, so it hides and refuses these. */
  readonly gated: boolean;
  readonly pipelineTag?: string;
  /** `cardData.license`. */
  readonly license?: string;
  /** `cardData.license_link`. */
  readonly licenseLink?: string;
  /** `cardData.instance_prompt`, when it is a string. */
  readonly instancePrompt?: string;
  readonly widget: readonly HubWidgetRaw[];
  readonly siblings: readonly HubSiblingRaw[];
  /** The commit the data describes. */
  readonly sha?: string;
}
