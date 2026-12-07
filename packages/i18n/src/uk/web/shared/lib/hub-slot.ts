import { frame } from '../../entities/frame.ts';
import { modelFiles } from '../../entities/model-files.ts';

/** The Ukrainian words of `web/shared/lib/hub-slot`: a hub file's slot and its progress. */
export const hubSlot = {
  /** The word of a download that waits for its turn. */
  queued: frame.job.state.queued,
  /** The word beside a file whose last download failed. */
  failed: modelFiles.state.failed,
  /** How far a transfer is: «4,2 з 13,3GB» (the first figure without its unit). */
  progress: (received: string, total: string): string => `${received} з ${total}`,
};
