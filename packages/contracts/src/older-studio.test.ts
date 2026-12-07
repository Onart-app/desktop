import { describe, expect, it } from 'vitest';

import { LlmServerStatusSchema } from './llm-hub.ts';
import { QueueStatusSchema } from './job.ts';
import { SettingsSchema } from './settings.ts';

const AT = '2026-10-24T10:00:00.000Z';

describe('readers of an older studio', () => {
  it.each([
    [
      'a queue status without the memory fields',
      QueueStatusSchema,
      { paused: false, running: null, queued: 2, waitingGpu: 0 },
      { waitingModel: 0, spell: null, turns: [] },
    ],
    [
      'an LLM server status without stale',
      LlmServerStatusSchema,
      { source: 'studio', state: 'ready', since: AT },
      {},
    ],
    [
      'settings without the memory section',
      SettingsSchema,
      {
        llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: false, temperature: 0.4 },
        network: { allowedHosts: [], lan: false, port: 8000 },
        paths: {},
        devices: { textEncoder: {} },
        models: { variants: {} },
      },
      {},
    ],
  ])('parses %s, filling in the defaults', (_name, schema, old, defaults) => {
    const parsed: Record<string, unknown> = schema.parse(old);
    expect(parsed).toEqual(expect.objectContaining({ ...old, ...defaults }));
  });
});
