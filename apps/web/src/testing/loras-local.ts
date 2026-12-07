import { mib } from './loras-studio.ts';

import type { HubLocal, HubRepo } from '@onart/contracts';

/**
 * The row core builds for a LoRA file the hub does not know: `local/<file name>` (every character outside `[\w.-]` as `_`), no files, always installed;
 * `name` is the file's catalog name, `label` what the row shows.
 */
export function localRepo(name: string, over: Partial<HubLocal> = {}, label = name): HubRepo {
  const stamp = '2026-10-17T10:00:00.000Z';
  return {
    repo: `local/${name.replaceAll(/[^\w.-]/g, '_')}`,
    author: 'local',
    provider: 'local',
    name: label,
    likes: 0,
    downloads: 0,
    createdAt: stamp,
    lastModified: stamp,
    kind: 'image',
    nsfw: false,
    fileCount: 1,
    installed: true,
    local: { name, sizeBytes: mib(120), compatibility: 'compatible', triggerWords: [], ...over },
  };
}
