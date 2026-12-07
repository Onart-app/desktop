/**
 * The `devices` section of `config.json` after a change, and the refusal of a text encoder that cannot run on the CPU
 * pure functions, no studio. `settings-sections-api.test.ts` proves the section reaches `settings.set`
 * with its mark, its refusal and its consumer (the next job's graph).
 */
import { describe, expect, it } from 'vitest';

import { deviceRefusal, devicesFile, devicesPart } from './settings-devices.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

describe('devicesFile', () => {
  it('merges the models a change names into the stored ones, forgets a model put back on gpu, and keeps every other key', () => {
    const stored = { textEncoder: { other: 'cpu' }, note: 'kept' };

    const onCpu = devicesFile(stored, { textEncoder: { a: 'cpu' } });
    expect(onCpu).toEqual({ textEncoder: { other: 'cpu', a: 'cpu' }, note: 'kept' });

    expect(devicesFile(onCpu, { textEncoder: { a: 'gpu', other: 'gpu' } })).toEqual({
      textEncoder: {},
      note: 'kept',
    });
    expect(devicesFile(undefined, { textEncoder: { a: 'gpu' } })).toEqual({ textEncoder: {} });
  });
});

describe('deviceRefusal', () => {
  const canRunOnCpu = (model: string): boolean => model === 'fits';

  it('names the first model put on cpu that cannot run there, and lets gpu through to clear a stale entry', () => {
    expect(
      deviceRefusal({ textEncoder: { fits: 'cpu', ghost: 'cpu' } }, canRunOnCpu),
    ).toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'devices.textEncoder', model: 'ghost' },
    });
    expect(
      deviceRefusal({ textEncoder: { ghost: 'gpu', fits: 'cpu' } }, canRunOnCpu),
    ).toBeUndefined();
    expect(deviceRefusal(undefined, canRunOnCpu)).toBeUndefined();
  });
});

describe('devicesPart', () => {
  // the shipped manifest: only the INT8 text encoder is marked `cpu`
  const manifestOf = (model: string) =>
    model === qwenImage21Adapter.manifest.id ? qwenImage21Adapter.manifest : undefined;
  const stored = { textEncoder: { [qwenImage21Adapter.manifest.id]: 'cpu', other: 'cpu' } };
  const pick = (textEncoder: string) => ({
    variants: { [qwenImage21Adapter.manifest.id]: { textEncoder } },
  });

  it('clears the processor entry of a model whose encoder variant changes to one that cannot run there, and keeps the rest', () => {
    expect(devicesPart(stored, { models: pick('bf16') }, manifestOf)).toEqual({
      devices: { textEncoder: { other: 'cpu' } },
    });
  });

  it('leaves the section alone for a variant that can run on the processor, and for a change that names neither', () => {
    expect(devicesPart(stored, { models: pick('int8_convrot') }, manifestOf)).toEqual({});
    expect(devicesPart(stored, {}, manifestOf)).toEqual({});
  });
});
