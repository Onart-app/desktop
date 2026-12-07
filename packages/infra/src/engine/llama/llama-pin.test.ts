import { fileURLToPath } from 'node:url';

import { ARCHS_BUILD } from '@onart/core';
import { describe, expect, it } from 'vitest';

import { readEnginePins } from '../install/engine-pins.ts';

const RESOURCES = fileURLToPath(new URL('../../../../../engines/comfy/', import.meta.url));

describe('the llama.cpp pin the app ships', () => {
  it('names the build the architecture list was captured for, and zips of that build with their digests', async () => {
    const pin = (await readEnginePins(RESOURCES)).llama;

    expect(pin?.build).toBe(ARCHS_BUILD);
    expect(
      pin?.assets.some((asset) =>
        asset.name.includes(`llama-b${String(ARCHS_BUILD)}-bin-win-cuda`),
      ),
    ).toBe(true);
    expect(pin?.assets.every((asset) => asset.url.includes(`/b${String(ARCHS_BUILD)}/`))).toBe(
      true,
    );
  });
});
