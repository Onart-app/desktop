import { spawn } from 'node:child_process';
import { join } from 'node:path';

import type { Browser } from './ports.ts';

/**
 * Opens a URL in the default browser through `explorer.exe <url>` (the shell's URL handler),
 * started directly with the URL as one argv entry — no cmd.exe, no shell string. The launcher
 * only ever passes `http://127.0.0.1:<port>`.
 */
export const explorerBrowser: Browser = {
  open: (url) => {
    if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\/?$/.test(url)) {
      throw new RangeError(`Refusing to open ${url}: only the studio's loopback URL`);
    }
    const explorer = join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe');
    const child = spawn(explorer, [url], { detached: true, stdio: 'ignore' });
    child.on('error', () => undefined);
    child.unref();
  },
};
