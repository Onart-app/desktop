import { describe, expect, it } from 'vitest';

import { makeActs } from './memory-acts.ts';

import type { Holding } from './memory-acts.ts';
import type { ModelId } from '@onart/contracts';

/** The acts over stand-ins that write every step they take into `steps`: only the order of a load's steps is looked at. */
const actsRecording = () => {
  const steps: string[] = [];
  const holding: Holding = async (models, run) => {
    steps.push(`hold ${models.join(',')}`);
    try {
      return await run();
    } finally {
      steps.push('release');
    }
  };
  const chosenModels = new Set<ModelId>();
  const acts = makeActs({
    service: {
      loadAtTurn: () => {
        steps.push('queue');
        return Promise.resolve({ started: [], refused: [] });
      },
    },
    targets: {
      guardModel: () => {
        steps.push('guard');
        return Promise.resolve();
      },
      keysOf: () => [],
    },
    clock: { now: () => new Date(0) },
    refresh: () => {
      steps.push('read');
      return Promise.resolve({});
    },
    choose: () => {
      steps.push('choose');
    },
    chosenOf: () => chosenModels,
    holding,
  } as unknown as Parameters<typeof makeActs>[0]);
  return { acts, steps, chosenModels };
};

describe('a load of a model', () => {
  it('holds the model from before the table is brought to the chosen set until the load is queued', async () => {
    const { acts, steps, chosenModels } = actsRecording();

    await acts.load({ targets: [{ model: 'stub' }, { llm: true }] }, { kind: 'agent', by: 'test' });

    expect(steps).toEqual(['hold stub', 'guard', 'choose', 'read', 'queue', 'release']);
    expect([...chosenModels]).toEqual(['stub']);
  });
});
