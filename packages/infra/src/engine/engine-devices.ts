import { engineAuthHeaders } from '../comfy/engine-secret.ts';

import type { EngineDevice, EngineDevices } from '@onart/core';

const BYTES_PER_MIB = 1024 ** 2;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const mibOf = (bytes: unknown): number =>
  typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0
    ? Math.round(bytes / BYTES_PER_MIB)
    : 0;

/**
 * Reads the `devices[]` of ComfyUI's `GET /system_stats` (memory in bytes, the primary device first) into MiB. An entry with no
 * name, type or index is dropped; a body with no `devices` list has none.
 */
const parseEngineDevices = (body: unknown): EngineDevice[] => {
  const list = isRecord(body) && Array.isArray(body.devices) ? (body.devices as unknown[]) : [];
  return list.flatMap((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.name !== 'string' ||
      typeof entry.type !== 'string' ||
      typeof entry.index !== 'number'
    ) {
      return [];
    }
    return [
      {
        name: entry.name,
        type: entry.type,
        index: entry.index,
        totalMb: mibOf(entry.vram_total),
        freeMb: mibOf(entry.vram_free),
      },
    ];
  });
};

/**
 * The real `EngineDevices`: one `GET /system_stats` on 127.0.0.1 with the engine's secret. Any failure (refused, timeout, a 401,
 * other JSON) is no devices, never an error: the budget keeps its last good reading.
 */
export const makeEngineDevices = (timeoutMs = 2000): EngineDevices => ({
  read: async (port) => {
    try {
      const response = await fetch(`http://127.0.0.1:${String(port)}/system_stats`, {
        headers: engineAuthHeaders(port),
        signal: AbortSignal.timeout(timeoutMs),
      });
      return response.ok ? parseEngineDevices(await response.json()) : [];
    } catch {
      // a stopped or busy engine answers nothing: no devices this time, the caller keeps what it last read
      return [];
    }
  },
});
