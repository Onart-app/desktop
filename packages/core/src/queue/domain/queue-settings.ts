/**
 * The scheduler's tunables: the server fills them from `config.json`. The idle deadlines
 * are not here any more: `core/memory` owns them, and the LLM's cool-down and VRAM figure are gone.
 */
export interface QueueSettings {
  /**
   * The floor of a job's working room in VRAM while its largest part still has to load: `max(minFreeVramMb, work)`; a job whose
   * largest part is already on the card needs only `work`. Default 4096.
   */
  readonly minFreeVramMb: number;
  /** How often a job that waits for VRAM looks again. Default 5 s. */
  readonly gatePollMs: number;
}

/** The queue's defaults. */
export const DEFAULT_QUEUE_SETTINGS: QueueSettings = {
  minFreeVramMb: 4096,
  gatePollMs: 5_000,
};
