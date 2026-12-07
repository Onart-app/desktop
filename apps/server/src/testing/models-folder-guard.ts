import { existsSync } from 'node:fs';
import { join } from 'node:path';

const reposModels = join(import.meta.dirname, '..', '..', '..', '..', 'models');

let existed = false;

/** Notes whether the dev default models folder (`<repo>/models`) exists before the run. */
export const setup = (): void => {
  existed = existsSync(reposModels);
};

/**
 * Fails the run when a test created the dev default models folder (`<repo>/models`, which only `loadProductionConfig`
 * hands out; a test studio's own models home is `<dataDir>/models`). It cannot see a write into that folder when it
 * already exists, so a test never takes the layout's `modelsHome`.
 */
export const teardown = (): void => {
  if (!existed && existsSync(reposModels)) {
    throw new Error(`a test wrote into ${reposModels}: give it its own modelsHome`);
  }
};
