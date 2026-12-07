/*
 * The preload script. Bundled as CJS by `scripts/build-app`: a sandboxed
 * preload cannot be an ES module. It may require only `electron`; everything else is inlined.
 * The logic is in `bridge.ts`, which a test runs on fakes.
 */
import { contextBridge, ipcRenderer } from 'electron';

import { AGENT_ARGUMENT, exposeBridge } from './bridge.ts';

/** The page's own address: the root config has no DOM types, and the preload runs in the page's window. */
declare const location: { readonly protocol: string };

exposeBridge(contextBridge, ipcRenderer, {
  agent: process.argv.includes(AGENT_ARGUMENT),
  // the shell's own start and notice pages are `data:` pages; only the studio's pages are served over http(s)
  web: /^https?:$/.test(location.protocol),
});
