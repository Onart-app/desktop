import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import { makeFakeAdapter, makeFakeEngine } from '../../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';

describe('the registries', () => {
  it('finds adapters by id, lists them and refuses a duplicate id', () => {
    const adapter = makeFakeAdapter();
    const registry = makeAdapterRegistry([adapter]);

    expect(registry.get('fake-model')).toBe(adapter);
    expect(registry.get('nope')).toBeUndefined();
    expect(registry.list()).toEqual([adapter]);
    expect(() => makeAdapterRegistry([adapter, makeFakeAdapter()])).toThrow(/two adapters/);
  });

  it('finds engines by kind and refuses a duplicate kind', () => {
    const entry = {
      engine: makeFakeEngine('fake', { writeOutput: () => undefined }),
      version: 'v',
      lock: 'l',
      usesGpu: false,
    };
    const registry = makeEngineRegistry([entry]);

    expect(registry.get('fake')).toBe(entry);
    expect(registry.get('other')).toBeUndefined();
    expect(registry.all()).toEqual([entry]);
    expect(() => makeEngineRegistry([entry, entry])).toThrow(/two engines/);
  });
});
