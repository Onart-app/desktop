/** One file attached to a release: its name, the address that serves its bytes (with a token when the repository is private) and its size. */
export interface FeedAsset {
  readonly name: string;
  readonly url: string;
  readonly bytes: number;
  /** The SHA-256 the release states for the file (GitHub's asset `digest`), when it states one. */
  readonly sha256?: string | undefined;
}

/** A release as the feed names it, before the studio judges whether it counts. */
export interface FeedRelease {
  /** The release's tag (`v0.2.0`). */
  readonly tag: string;
  readonly prerelease: boolean;
  /** The notes the author wrote, empty when none. */
  readonly notes: string;
  readonly publishedAt: string | null;
  readonly assets: readonly FeedAsset[];
}
