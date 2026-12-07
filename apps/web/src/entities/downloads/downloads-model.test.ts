import { describe, expect, it } from 'vitest';

import {
  cancelsOf,
  downloadFeedOf,
  downloadKey,
  isStalled,
  ownerKey,
  totalsOf,
} from './downloads-model.ts';

import type { ActiveDownload, ModelDownloadEvent } from '@onart/contracts';

const progress = {
  name: 'f.safetensors',
  state: 'downloading',
  received: 0,
  total: 100,
  percent: 0,
} as const;
const model: ActiveDownload = { catalog: 'models', target: 'qwen', role: 'vae', ...progress };
const lora: ActiveDownload = {
  catalog: 'loras',
  repo: 'acme/ink',
  path: 'a/b.safetensors',
  ...progress,
};

describe('downloadKey', () => {
  it('is the same for a listed file and for the event that names it', () => {
    const event: ModelDownloadEvent = {
      target: 'qwen',
      role: 'vae',
      ...progress,
    };
    expect(downloadKey({ catalog: 'models', event })).toBe(downloadKey(model));
    expect(
      downloadKey({
        catalog: 'loras',
        event: { repo: 'acme/ink', path: 'a/b.safetensors', ...progress },
      }),
    ).toBe(downloadKey(lora));
  });

  it('tells apart two variants of one role and the same repo and path in two catalogs', () => {
    expect(downloadKey({ ...model, variant: 'int4' })).not.toBe(downloadKey(model));
    expect(downloadKey({ ...lora, catalog: 'llm' })).not.toBe(downloadKey(lora));
  });
});

describe('downloadFeedOf', () => {
  it('reads the three download events with their catalog, and nothing else', () => {
    const at = '2026-10-28T10:00:00.000Z';
    expect(
      downloadFeedOf({
        id: 1,
        type: 'loras.download',
        at,
        data: { repo: 'acme/ink', path: 'x', ...progress },
      })?.catalog,
    ).toBe('loras');
    expect(downloadFeedOf({ id: 2, type: 'queue.status', at, data: {} } as never)).toBeNull();
  });
});

describe('isStalled', () => {
  it('is true once the bytes have stood still for 5 s, and never with nothing queued', () => {
    expect([isStalled(1000, 5999), isStalled(1000, 6000), isStalled(null, 60_000)]).toEqual([
      false,
      true,
      false,
    ]);
  });
});

describe('totalsOf', () => {
  it('counts the bytes of every file of the run, and the finished ones stay in', () => {
    const files = [
      { ...model, received: 50 },
      { ...lora, state: 'queued' as const },
    ];
    expect(totalsOf(files, 0)).toEqual({
      files: 2,
      received: 50,
      total: 200,
      remaining: 150,
      percent: 25,
    });
    // a file of 100 bytes finished before: the figure does not step back
    expect(totalsOf(files, 100)).toEqual({
      files: 2,
      received: 150,
      total: 300,
      remaining: 150,
      percent: 50,
    });
  });

  it('is zero with nothing to count', () => {
    expect(totalsOf([], 0)).toEqual({ files: 0, received: 0, total: 0, remaining: 0, percent: 0 });
  });
});

describe('the files of one owner', () => {
  const second: ActiveDownload = { ...model, role: 'diffusion' };
  const otherLora: ActiveDownload = { ...lora, path: 'c/d.safetensors' };

  it('are one row: a model by its target, a repo by its name', () => {
    expect(ownerKey(model)).toBe(ownerKey(second));
    expect(ownerKey(lora)).toBe(ownerKey(otherLora));
    expect(ownerKey(model)).not.toBe(ownerKey(lora));
  });

  it('stop with one call for a model and one for each file of a repo', () => {
    expect(cancelsOf([model, second])).toEqual([{ catalog: 'models', target: 'qwen' }]);
    expect(cancelsOf([lora, otherLora])).toEqual([
      { catalog: 'loras', repo: 'acme/ink', path: 'a/b.safetensors', model: undefined },
      { catalog: 'loras', repo: 'acme/ink', path: 'c/d.safetensors', model: undefined },
    ]);
    expect(cancelsOf([])).toEqual([]);
  });
});
