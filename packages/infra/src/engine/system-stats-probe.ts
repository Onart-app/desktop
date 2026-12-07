import { engineAuthHeaders } from '../comfy/engine-secret.ts';

import type { EngineProbe } from '@onart/core';

/**
 * The real `EngineProbe`: ComfyUI is ready once `GET /system_stats` on 127.0.0.1, with the engine's secret
 * (`comfy/engine-secret.ts`), answers 200 with its `system` block, and the same request without it answers 401. Any failure
 * (refused, timeout, a 401, other JSON) is "not yet"; so is an engine that answers without its secret: ComfyUI starts anyway
 * when the pack that holds the door fails to load, and would answer any local process.
 */
export const makeSystemStatsProbe = (timeoutMs = 2000): EngineProbe => ({
  ready: async (port) => {
    const stats = (headers: Record<string, string>): Promise<Response> =>
      fetch(`http://127.0.0.1:${String(port)}/system_stats`, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
    try {
      const response = await stats(engineAuthHeaders(port));
      if (!response.ok) {
        return false;
      }
      const body: unknown = await response.json();
      if (typeof body !== 'object' || body === null || !('system' in body)) {
        return false;
      }
      return (await stats({})).status === 401;
    } catch {
      return false;
    }
  },
});
