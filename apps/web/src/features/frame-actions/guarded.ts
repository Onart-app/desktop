import { showToast } from '../../shared/ui/index.ts';

/** Runs `work`; a failure becomes a toast of a few words (`failure`) instead of an unhandled rejection. */
export async function guarded(failure: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch {
    showToast({ text: failure, failed: true });
  }
}
