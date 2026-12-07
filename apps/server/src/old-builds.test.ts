/**
 * The previous engine build goes only once the new one has started well: its first `ready` while it is in force. A start that fails
 * keeps it, and a removal that fails is logged and left to the next start.
 */
import { makeFixedClock, makeMemoryEventBus } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';
import { pino } from 'pino';

import { makeOldBuilds } from './old-builds.ts';

import type { EventDraft } from '@onart/core';

const comfy = (state: 'ready' | 'failed' | 'starting'): EventDraft => ({
  type: 'engine.status',
  data: { kind: 'comfy', state, model: null },
});

const world = () => {
  const bus = makeMemoryEventBus(makeFixedClock('2026-01-01T00:00:00Z'));
  const builds = makeOldBuilds(bus, pino({ level: 'silent' }));
  const removed: string[] = [];
  builds.remove = (folder) => {
    removed.push(folder);
    return Promise.resolve({ files: 1, bytes: 4 });
  };
  /** Lets the removal a `ready` started finish: it is the next promise turn. */
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  return { bus, builds, removed, settle };
};

describe('removing the previous engine build', () => {
  it('removes it on the first ready of the new build and once only', async () => {
    const w = world();
    let inForce = false;
    w.builds.afterReady({
      engine: 'comfy',
      folder: 'E:\\Engines\\comfy',
      newIsInForce: () => inForce,
    });

    w.bus.publish(comfy('starting'));
    w.bus.publish(comfy('ready')); // the home in force is not the new one yet
    inForce = true;
    w.bus.publish(comfy('ready'));
    w.bus.publish(comfy('ready'));
    await w.settle();

    expect(w.removed).toEqual(['E:\\Engines\\comfy']);
    expect(w.bus.subscriberCount()).toBe(0);
  });

  it('keeps it when the first start fails, even if a later start is ready', async () => {
    const w = world();
    w.builds.afterReady({
      engine: 'comfy',
      folder: 'E:\\Engines\\comfy',
      newIsInForce: () => true,
    });

    w.bus.publish(comfy('failed'));
    w.bus.publish(comfy('ready'));
    await w.settle();

    expect(w.removed).toEqual([]);
  });

  it('waits for llama.cpp’s own ready, and not for ComfyUI’s', async () => {
    const w = world();
    w.builds.afterReady({
      engine: 'llama',
      folder: 'E:\\Engines\\llama-b1',
      newIsInForce: () => true,
    });

    w.bus.publish(comfy('ready'));
    await w.settle();
    expect(w.removed).toEqual([]);

    w.bus.publish({
      type: 'llm.server',
      data: { source: 'studio', state: 'ready', since: '2026-01-01T00:00:00Z' },
    });
    await w.settle();
    expect(w.removed).toEqual(['E:\\Engines\\llama-b1']);
  });
});
