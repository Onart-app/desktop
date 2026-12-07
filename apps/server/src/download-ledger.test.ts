import { describe, expect, it } from 'vitest';

import { makeDownloadLedger } from './download-ledger.ts';

import type { StudioEvent } from '@onart/contracts';
import type { EventListener } from '@onart/core';

/** A ledger over a bus whose events the test sends itself. */
const setup = () => {
  const listeners: EventListener[] = [];
  const ledger = makeDownloadLedger(
    {
      subscribe: (listener) => {
        listeners.push(listener);
        return () => undefined;
      },
    },
    (target) => (target === 'qwen' ? 'Qwen' : undefined),
  );
  let id = 0;
  const send = (type: StudioEvent['type'], data: object): void => {
    id += 1;
    for (const listener of listeners) {
      listener({ id, at: '2026-11-06T10:00:00.000Z', type, data } as StudioEvent);
    }
  };
  return { ledger, send };
};

const progress = { name: 'x.safetensors', received: 5, total: 50, percent: 10 };
const failed = (repo: string, extra: object = {}) =>
  ({
    repo,
    path: 'x.safetensors',
    ...progress,
    state: 'failed',
    error: { reason: 'network', message: 'cut' },
    ...extra,
  }) as const;

describe('the download ledger', () => {
  it('keeps a failure with its reason until the file is queued again, and a LoRA with its adapter', () => {
    const { ledger, send } = setup();

    send('loras.download', failed('acme/ink', { model: 'qwen' }));
    send('models.download', {
      target: 'qwen',
      role: 'vae',
      ...progress,
      state: 'failed',
      error: { reason: 'low-disk', message: 'no room' },
    });

    expect(ledger.failed()).toEqual([
      {
        catalog: 'loras',
        repo: 'acme/ink',
        path: 'x.safetensors',
        model: 'qwen',
        name: 'x.safetensors',
        received: 5,
        total: 50,
        error: { reason: 'network', message: 'cut' },
      },
      {
        catalog: 'models',
        target: 'qwen',
        role: 'vae',
        modelName: 'Qwen',
        name: 'x.safetensors',
        received: 5,
        total: 50,
        error: { reason: 'low-disk', message: 'no room' },
      },
    ]);
    expect(ledger.adapterOf({ catalog: 'loras', repo: 'acme/ink', path: 'x.safetensors' })).toBe(
      'qwen',
    );

    send('loras.download', { ...failed('acme/ink', { model: 'qwen' }), state: 'queued' });

    expect(ledger.failed().map((one) => one.catalog)).toEqual(['models']);
  });

  it('keeps the newest thirty failures and no more', () => {
    const { ledger, send } = setup();

    for (let at = 0; at < 35; at += 1) {
      send('llm.download', failed(`acme/repo-${String(at)}`, { role: 'model' }));
    }

    const kept = ledger.failed().map((one) => ('repo' in one ? one.repo : ''));
    expect(kept).toHaveLength(30);
    expect(kept[0]).toBe('acme/repo-5');
    expect(kept.at(-1)).toBe('acme/repo-34');
  });
});
