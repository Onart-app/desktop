import { usePortField } from '../../shared/lib/index.ts';
import { checkPort, portDraft, portRefusal } from './network-view.ts';

import type { ComputedRef } from 'vue';

/**
 * The «Порт» field: the shared port field (`usePortField`) with the network page's rule. A commit is judged by the
 * contracts' port rule before anything is sent; a good port is ONE `settings.set` (`send`, which answers the stored port); the
 * studio's own refusal says «Порт зайнятий» when another program holds the port, else «Порт не прийнято». The port moves
 * live. The default port is the empty draft.
 */
export function usePort(stored: ComputedRef<number>, send: (port: number) => Promise<number>) {
  return usePortField(stored, {
    check: checkPort,
    draft: portDraft,
    send,
    refusalOf: portRefusal,
  });
}
