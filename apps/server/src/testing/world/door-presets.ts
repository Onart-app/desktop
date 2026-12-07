/**
 * The presets of the generating doors: the states in which `generate.submit`, `postprocess.run` and `memory.load` refuse at once
 * for what the work stands on. Each is the world's switch plus the calls a reviewer could make by hand, so a live check looks at
 * the refusal on a screen or reads it through `onart` and MCP. The `cloud/*` presets (a remote model's key, its switch for agents, its failures) are among them.
 */
import { CLOUD_PRESETS } from './cloud-scene.ts';
import { toInstalled, toNotInstalled } from './environment-presets.ts';

import type { Preset } from './presets.ts';

/** The presets of this file (spread into `PRESETS`). */
export const DOOR_PRESETS: Readonly<Record<string, Preset>> = {
  ...CLOUD_PRESETS,
  'engine/missing': {
    about:
      'the fake ComfyUI is out of use as on a PC with no engine: `generate.submit`, `postprocess.run` and `memory.load` of a model refuse with `ENGINE_UNAVAILABLE` and `details.reason` `engine-missing`, and the environment reads not installed (the first run’s engine step); stops the engine first; `engine/present` undoes it',
    run: async (world) => {
      await toNotInstalled(world);
      world.switches.engineMissing = true;
      return { engine: 'missing', environment: (await world.client.environment.status()).state };
    },
  },
  'engine/present': {
    about:
      'puts the fake ComfyUI back in use after `engine/missing`, with the environment installed again on the fake machine',
    run: async (world) => {
      world.switches.engineMissing = false;
      await toInstalled(world);
      return { engine: 'present', environment: (await world.client.environment.status()).state };
    },
  },
};
