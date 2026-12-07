import { describe, expect, it } from 'vitest';

import { encoderOnCpuOf, variantPick } from './submit-support.ts';
import { openStopRig } from './testing/stop-rig.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

import type { StudioConfig } from './config.ts';
import type { Manifest } from '@onart/contracts';
import type { SettingsStore } from './settings.ts';
import type { Logger } from 'pino';

const { manifest } = qwenImage21Adapter;
const MODEL = manifest.id;

/** Only the part of the config the test reads. */
const configWith = (device: 'cpu' | 'gpu' | undefined): StudioConfig =>
  ({ devices: { textEncoder: device === undefined ? {} : { [MODEL]: device } } }) as StudioConfig;

describe('encoderOnCpuOf', () => {
  it('is true only when the setting says cpu AND the encoder variant in use carries cpu', () => {
    expect(encoderOnCpuOf(manifest, 'int8_convrot', configWith('cpu'))).toBe(true);
  });

  it('is false for the setting cpu on a variant that does not carry cpu: the encoder runs on the GPU', () => {
    expect(encoderOnCpuOf(manifest, 'bf16', configWith('cpu'))).toBe(false);
  });

  it('is false when the setting does not say cpu, or there is no manifest', () => {
    expect(encoderOnCpuOf(manifest, 'int8_convrot', configWith('gpu'))).toBe(false);
    expect(encoderOnCpuOf(manifest, 'int8_convrot', configWith(undefined))).toBe(false);
    expect(encoderOnCpuOf(undefined, 'int8_convrot', configWith('cpu'))).toBe(false);
  });
});

describe('variantPick (the first look at the files)', () => {
  it('a studio that stops while its first look is under way closes its database and publishes nothing after it', async () => {
    const rig = await openStopRig();
    try {
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let started = (): void => undefined;
      const looking = new Promise<void>((resolve) => {
        started = resolve;
      });
      // a model whose one file is whole at the size its manifest names
      const local = {
        id: 'held-model',
        sources: {
          diffusion: {
            folder: 'diffusion_models',
            variants: [{ id: 'local', file: 'held.safetensors', bytes: 4, origin: 'local' }],
          },
        },
      } as unknown as Manifest;
      const config = {
        paths: {},
        modelsHome: 'models',
        guardedDrive: undefined,
        models: { variants: {} },
      } as unknown as StudioConfig;

      variantPick({
        settings: { config: () => config } as unknown as SettingsStore,
        bus: rig.bus,
        log: { child: () => ({ warn: () => undefined }) } as unknown as Logger,
        stopping: rig.stopping,
        registered: { list: () => [{ manifest: local }] as never },
        files: {
          locate: async (root, folder) => {
            started();
            await held;
            return { folder, path: root, sizeBytes: 4, mtimeMs: 0 };
          },
        },
      }); // its first look starts here and is held in the locator
      await looking;
      rig.stop();
      release();

      expect(await rig.settled()).toEqual([]);
      expect(rig.publishedAfterStop()).toBe(0);
    } finally {
      await rig.dispose();
    }
  });
});
