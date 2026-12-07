import { join } from 'node:path';

import { makeMaterialIcons } from '@onart/core';
import { makeMaterialFiles, makeMaterialSource, systemClock } from '@onart/infra';

import type { MaterialIcons, MaterialSource, WorkspaceRepository } from '@onart/core';

/**
 * The Material Symbols the workspace look offers: Google's list and drawings fetched when asked and kept under
 * `<data>/cache/material`, the drawings of the icons the workspaces wear never trimmed. `source` is the real Google unless a test brings its own.
 */
export const wireMaterialIcons = (
  dataDir: string,
  workspaces: Pick<WorkspaceRepository, 'list'>,
  source: MaterialSource = makeMaterialSource(),
): MaterialIcons =>
  makeMaterialIcons({
    source,
    store: makeMaterialFiles(join(dataDir, 'cache', 'material')),
    clock: systemClock,
    worn: () => workspaces.list().map((workspace) => workspace.icon),
  });
