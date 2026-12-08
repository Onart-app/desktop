/**
 * The PC the world runs on, for the hardware check and the torch build: classes of machine (an NVIDIA card of 24, 12, 8
 * or 4 GB, one on an old driver, an AMD one, an Intel one, none), each a whole PC the world's hardware probe reports. A preset also lays the engine's
 * install record as an install on that PC would (its torch build and device), so the studio reads the tier of an installed
 * engine, and an install the SPA starts from `environment/not-installed` ends with the same build. The world starts with no class:
 * the reader learns nothing and the studio assumes the NVIDIA path, as before. That unread PC is only a fresh world's: a read
 * that fails keeps the last good facts, so no preset can unlearn a class (start a new world to see it again).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { HARDWARE_CLASSES, installedTorchOn } from '@onart/core/testing';
import { lockSha256, TORCH_BUILDS } from '@onart/infra';
import { writeFakeEngineHome } from '@onart/infra/testing';

import { worldEngineHome } from './environment-presets.ts';
import { REPO } from './world.ts';

import type { HardwareFacts } from '@onart/contracts';
import type { HardwareClass } from '@onart/core/testing';
import type { Preset } from './presets.ts';
import type { World } from './world.ts';

/**
 * Makes `facts` the PC of the world and answers the studio's report of it. An NVIDIA card is also what nvidia-smi reports (the
 * studio's one figure for the card); any other PC has no nvidia-smi reading. The install record, when there is one, becomes
 * that of an install on this PC.
 */
export const setHardware = async (world: World, facts: HardwareFacts) => {
  world.switches.hardware = facts;
  const nvidia = facts.gpus.filter((gpu) => gpu.vendor === 'nvidia');
  // another vendor's card has no nvidia-smi, but the engine's own device list tells its memory once it has run: that is the figure
  // the studio keeps as the card's last good reading, so a class set after an NVIDIA one never keeps the NVIDIA card's memory
  const device = installedTorchOn(facts).device;
  world.switches.gpuTotalMb = nvidia[0]?.vramMb ?? device?.totalMb ?? undefined;
  world.switches.gpuCards =
    nvidia.length === 0
      ? undefined
      : nvidia.map((gpu, index) => ({
          index,
          name: gpu.name,
          totalMb: gpu.vramMb ?? 0,
          freeMb: gpu.vramMb ?? 0,
        }));
  const home = worldEngineHome(world.dataDir);
  if (existsSync(join(home, 'install.json'))) {
    const torch = installedTorchOn(facts);
    const lock = await lockSha256(join(REPO, 'engines', 'comfy', TORCH_BUILDS[torch.build].lock));
    await writeFakeEngineHome(home, lock, torch);
  }
  return world.client.system.hardware({ refresh: true });
};

/** The preset of one hardware class. */
const classPreset = (about: string, name: HardwareClass): Preset => ({
  about: `${about}; answers \`system.hardware\``,
  run: (world) => setHardware(world, HARDWARE_CLASSES[name]),
});

/** The presets of this file (spread into `PRESETS`). */
export const HARDWARE_PRESETS: Readonly<Record<string, Preset>> = {
  'hardware/nvidia-24': classPreset(
    'the PC has an RTX 3090 (24 GB): build cu130, tier good',
    'nvidia24',
  ),
  'hardware/nvidia-12': classPreset(
    'the PC has an RTX 4070 SUPER (12 GB): build cu130, tier good',
    'nvidia12',
  ),
  'hardware/nvidia-8': classPreset(
    'the PC has an RTX 3060 Ti (8 GB): build cu130, a small card',
    'nvidia8',
  ),
  'hardware/nvidia-4': classPreset(
    'the PC has a GTX 1650 (4 GB): build cu130, a small card',
    'nvidia4',
  ),
  'hardware/amd': classPreset(
    'the PC has an RX 7900 XTX: build rocm, unverified; the engine record is that of such an install',
    'amd',
  ),
  'hardware/intel': classPreset(
    'the PC has an Arc A770: build xpu, unverified; the engine record is that of such an install',
    'intel',
  ),
  'hardware/nvidia-old-driver': classPreset(
    'the PC has an RTX 3090 on driver 552.22, too old for cu130: build cu126 and the old-driver warning',
    'nvidiaOldDriver',
  ),
  'hardware/two-cards': classPreset(
    'the PC has an RTX 3090 and an RTX 3080 Ti: both are listed in the status, the budget is the 3090’s 24 GB',
    'twoCards',
  ),
  'hardware/none': classPreset(
    'the PC has no graphics card: build cpu, tier none; the engine runs on the processor',
    'none',
  ),
};
