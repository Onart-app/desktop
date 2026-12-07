/**
 * The window's answer to its page dying (out of memory on a big gallery, a failure of the GPU process) while the backend is
 * healthy: the watch sees `/health` answer and would leave the window blank for good. The first death is logged and the window
 * shows again what it showed (the studio goes through the one loader); a second one within {@link QUICK_FAILURE_MS} shows a page
 * that says so, with the way on, so a page that dies on load cannot loop. Everything goes through ports.
 */
import { rendererGonePage } from './crash-page.ts';
import { QUICK_FAILURE_MS } from './server-watch.ts';

import type { ClockPort, ShellPorts } from './ports.ts';
import type { Quit } from './quit.ts';
import type { WindowOwner } from './window-owner.ts';

/** What the answer to a dead page needs. */
export interface RendererGoneDeps {
  readonly ports: Pick<ShellPorts, 'log'> & { readonly clock: ClockPort };
  readonly owner: WindowOwner;
  /** «Вийти» on the page that says the window keeps dying. */
  readonly quit: Quit;
}

/** Starts hearing the window's renderer die. Call it once per window. */
export const watchRenderer = ({ ports, owner, quit }: RendererGoneDeps): void => {
  const { log, clock } = ports;
  let lastDeath: number | undefined;
  owner.window.onRendererGone((reason) => {
    const now = clock.now();
    const repeated = lastDeath !== undefined && now - lastDeath < QUICK_FAILURE_MS;
    lastDeath = now;
    log.error('renderer-gone', { reason, repeated });
    if (!repeated) {
      void owner.reload();
      return;
    }
    owner.raise();
    void owner.showPage(rendererGonePage(), {
      retry: () => {
        // The user loads the studio on purpose: the next death starts the count again.
        lastDeath = undefined;
        void owner.loadStudio();
      },
      quit: () => {
        void quit.request();
      },
    });
  });
};
