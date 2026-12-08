import { useEngineStart } from '../../entities/environment/index.ts';
import { useUpdateAct } from '../../entities/update/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { ActDownloadKind } from '@onart/contracts';

/**
 * Runs an act again whose file failed, by the call its own views make: the update's `update.apply`, the engine's start the settings'
 * button makes (`useEngineStart`: `environment.install` or `sync`, ComfyUI stopped first when it idles; while the other engine installs
 * the retry waits its turn in the engine queue, its row saying so). The act fetches its files through the chain again, and the `queued`
 * event of the failed file takes its row off. A refusal of the engine's start is told in a toast in the install's own words; the
 * update's refusal is the status's, which its block already says. Call it in `setup`.
 */
export function useActRetry() {
  const engine = useEngineStart();
  const update = useUpdateAct();

  /** Runs the act of `kind` again. */
  async function retryAct(kind: ActDownloadKind): Promise<void> {
    if (kind === 'update') {
      try {
        await update.apply();
      } catch {
        // the studio refused: the update's block says why from the status
      }
      return;
    }
    const refusal = await engine.start('retry', kind === 'llama' ? 'llama' : 'comfy');
    if (refusal !== null) {
      showToast({ text: refusal.lines.join(', '), failed: true });
    }
  }

  return { retryAct };
}
