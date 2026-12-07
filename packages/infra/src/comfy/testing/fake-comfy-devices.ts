/** One device the fake engine lists in `GET /system_stats`, its memory in MiB. */
export interface FakeDevice {
  readonly name: string;
  readonly type: 'cuda' | 'xpu' | 'cpu';
  readonly index: number;
  readonly vramTotalMb: number;
  readonly vramFreeMb: number;
}

const BYTES_PER_MIB = 1024 ** 2;

/** `GET /system_stats`: the `system` block and the devices as the engine serves them, memory in bytes. */
export const systemStatsBody = (devices: readonly FakeDevice[] = []): Record<string, unknown> => ({
  system: { comfyui_version: '0.40.0' },
  devices: devices.map((device) => ({
    name: device.name,
    type: device.type,
    index: device.index,
    vram_total: device.vramTotalMb * BYTES_PER_MIB,
    vram_free: device.vramFreeMb * BYTES_PER_MIB,
  })),
});
