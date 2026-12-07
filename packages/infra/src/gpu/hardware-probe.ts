import { release as osRelease } from 'node:os';

import { driveOf } from '../engine/install/helpers.ts';
import { readNvidiaCards } from './nvidia-smi.ts';
import { readWindowsAdapters } from './windows-hardware.ts';

import type { NvidiaCard, RunNvidiaSmi } from './nvidia-smi.ts';
import type { RunPowerShell } from '../engine/powershell.ts';
import type { DiskProbe, HardwareProbe, MemoryProbe } from '@onart/core';
import type { HardwareFacts, HardwareGpu } from '@onart/contracts';

const MIB = 1024 * 1024;

/** The Windows build number out of `os.release()` (`10.0.26300`); null when it is not that form. */
const windowsBuild = (release: string): number | null => {
  const match = /^10\.0\.(\d+)$/.exec(release);
  return match === null ? null : Number(match[1]);
};

/** The card's name without the brand prefix and case, so CIM's and nvidia-smi's spellings of one card meet. */
const nameKey = (name: string): string =>
  name
    .replace(/^nvidia\s+/i, '')
    .trim()
    .toLowerCase();

/** An adapter built from nvidia-smi alone (CIM did not list it). */
const adapterOf = (card: NvidiaCard): HardwareGpu => ({
  vendor: 'nvidia',
  name: card.name,
  vramMb: card.totalMb,
  integrated: false,
  driver: card.driver,
  computeCap: card.computeCap,
});

/**
 * Puts nvidia-smi's figures on the NVIDIA adapters CIM listed: its total memory, driver and compute capability win over the
 * registry's. A card meets the adapter of the same name first, then the first NVIDIA adapter not yet met; a card CIM did not
 * list is added. With no CIM list (PowerShell failed) the cards alone are the NVIDIA adapters. Null when neither source read.
 */
export const mergeAdapters = (
  windows: readonly HardwareGpu[] | null,
  cards: readonly NvidiaCard[],
): HardwareGpu[] | null => {
  if (windows === null && cards.length === 0) {
    return null;
  }
  const merged = [...(windows ?? [])];
  const met = new Set<number>();
  for (const card of cards) {
    const free = (at: number): boolean => merged[at]?.vendor === 'nvidia' && !met.has(at);
    const same = merged.findIndex(
      (gpu, at) => free(at) && nameKey(gpu.name) === nameKey(card.name),
    );
    const at = same >= 0 ? same : merged.findIndex((_gpu, index) => free(index));
    if (at < 0) {
      merged.push(adapterOf(card));
      met.add(merged.length - 1);
    } else {
      met.add(at);
      merged[at] = adapterOf(card);
    }
  }
  return merged;
};

/** What {@link makeHardwareProbe} reads from; the optional ones default to the real machine. */
export interface HardwareProbeOptions {
  /** A path on the engine's drive (the engine folder, which may not exist yet). */
  readonly engineHome: () => string;
  readonly memory: MemoryProbe;
  readonly disks: DiskProbe;
  /** Reports a source that failed; the read goes on with the others. */
  readonly onError?: (source: string, error: unknown) => void;
  readonly platform?: string;
  readonly release?: string;
  readonly runPowerShell?: RunPowerShell;
  readonly runNvidiaSmi?: RunNvidiaSmi;
}

/** The free space of the engine folder's drive; null when the folder is on no lettered drive or cannot be read. */
const engineDisk = async (options: HardwareProbeOptions): Promise<HardwareFacts['engineDisk']> => {
  const drive = driveOf(options.engineHome());
  if (drive === undefined) {
    return null;
  }
  try {
    const usage = await options.disks.usage(`${drive}\\`);
    return { drive, freeMb: Math.floor(usage.freeBytes / MIB) };
  } catch (error) {
    options.onError?.('disk', error);
    return null;
  }
};

/**
 * Reads the PC: the adapters through one PowerShell call and nvidia-smi, the OS and RAM through `node:os`,
 * and the engine drive's free space. On Windows it is the 1-3 s of PowerShell, so it is asked in the background and not per
 * request. Off Windows there are no adapters to list. Null when no source could list the adapters: that is a failed read, not
 * a PC without a GPU.
 */
export const makeHardwareProbe = (options: HardwareProbeOptions): HardwareProbe => ({
  read: async () => {
    const platform = options.platform ?? process.platform;
    const release = options.release ?? osRelease();
    const os = { platform, release, build: platform === 'win32' ? windowsBuild(release) : null };
    const ramMb = options.memory.read()?.totalMb ?? null;
    if (platform !== 'win32') {
      return { gpus: [], ramMb, os, engineDisk: await engineDisk(options) };
    }
    const [windows, cards, disk] = await Promise.all([
      readWindowsAdapters(options.runPowerShell).catch((error: unknown) => {
        options.onError?.('adapters', error);
        return null;
      }),
      readNvidiaCards(options.runNvidiaSmi),
      engineDisk(options),
    ]);
    const gpus = mergeAdapters(windows, cards);
    return gpus === null ? null : { gpus, ramMb, os, engineDisk: disk };
  },
});
