/** One variant of a role, as the manifest's `sources` holds it. */
export interface PlannedVariant {
  readonly id: string;
  readonly label: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly origin: 'official' | 'community';
  /** The lowest compute capability of a card that runs the file; absent: any. */
  readonly minComputeCap?: number;
  /** The text encoder file is known to load on the processor (a hand-read fact, the review's `variants`); absent: not known. */
  readonly cpu?: true;
}

/** The files of one role: the folder (a collision sub-folder included), the default variant and the variants. */
export interface PlannedRole {
  readonly role: string;
  readonly folder: string;
  readonly default: string;
  readonly variants: readonly PlannedVariant[];
}
