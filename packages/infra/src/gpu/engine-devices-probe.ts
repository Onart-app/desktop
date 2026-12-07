import type { EngineDevices, GpuProbe } from '@onart/core';

/** What {@link makeEngineDevicesProbe} reads through. */
export interface EngineDevicesProbeDeps {
  readonly devices: EngineDevices;
  /** The port of the engine while it answers; undefined while it does not run (nothing is asked then). */
  readonly port: () => number | undefined;
}

/**
 * The GPU read from the engine's own device list, for a PC with no nvidia-smi (AMD, Intel): the primary device is the diffusion
 * card, the rest are listed beside it. The processor is never a card. Null while the engine does not run or lists no card.
 */
export const makeEngineDevicesProbe = ({ devices, port }: EngineDevicesProbeDeps): GpuProbe => ({
  read: async () => {
    const at = port();
    if (at === undefined) {
      return null;
    }
    const cards = (await devices.read(at))
      .filter((device) => device.type !== 'cpu')
      .map(({ index, name, totalMb, freeMb }) => ({ index, name, totalMb, freeMb }));
    const [diffusion] = cards;
    return diffusion === undefined
      ? null
      : {
          name: diffusion.name,
          totalMb: diffusion.totalMb,
          freeMb: diffusion.freeMb,
          foreign: [],
          cards,
        };
  },
});

/**
 * One GPU probe over two sources: nvidia-smi answers first and the engine's devices are not asked while it does; only when
 * nvidia-smi gives nothing (AMD and Intel, or one failed call) does the engine's list answer.
 */
export const makeGpuProbe = (nvidia: GpuProbe, engine: GpuProbe): GpuProbe => ({
  read: async () => (await nvidia.read()) ?? engine.read(),
});
