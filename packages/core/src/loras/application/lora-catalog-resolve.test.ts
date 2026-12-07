import { describe, expect, it } from 'vitest';

import {
  FAKE_LORAS,
  flux2LikeHeader,
  makeFakeAdapter,
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraOrigins,
  makeMemoryLoraTriggers,
} from '../../testing/index.ts';
import { makeLoraCatalog } from './lora-catalog.ts';

const DESKTOP = 'C:\\Models\\loras';
const MODEL = makeFakeAdapter(FAKE_LORAS).manifest;

describe('resolve: a verdict from tensor names is not the engine’s word', () => {
  it('uses a file judged incompatible and warns, as for an unrecognised one', async () => {
    const files = makeMemoryLoraFiles();
    const catalog = makeLoraCatalog({
      files,
      hashes: makeMemoryLoraHashCache(),
      triggers: makeMemoryLoraTriggers(),
      origins: makeMemoryLoraOrigins(),
      folders: () => [DESKTOP],
    });
    files.put(`${DESKTOP}\\flux.safetensors`, { header: flux2LikeHeader(), content: 'f' });

    const result = await catalog.resolve(MODEL, [{ name: 'flux' }]);

    expect(result.loras.map((lora) => lora.name)).toEqual(['flux.safetensors']);
    expect(result.warnings).toHaveLength(1);
  });
});
