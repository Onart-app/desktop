import { describe, expect, it } from 'vitest';

import { knobPatch, knobRows } from './knobs-view.ts';

import type { CheckLine } from './check-line.ts';
import type { KnobRow } from './knobs-view.ts';
import type { LlmSettings } from '@onart/contracts';

const saved: LlmSettings = {
  baseUrl: 'https://openrouter.ai/api/v1',
  apiKeySet: true,
  temperature: 0.4,
  sampling: { topK: 12 },
};

const reported = (...keys: ('temperature' | 'topP' | 'topK')[]): CheckLine => ({
  kind: 'ok',
  models: 1,
  knobs: keys.map((key) => ({ key })),
  priced: false,
});

describe('the knob rows of the assistant’s server', () => {
  it('draws the knobs the server reported in the table’s order, whatever order it named them', () => {
    expect(knobRows(reported('topK', 'temperature'), saved).map((row) => row.key)).toEqual([
      'temperature',
      'topK',
    ]);
  });

  it('draws none before a check, after a failed one, or when the server reported none', () => {
    expect(knobRows({ kind: 'none' }, saved)).toEqual([]);
    expect(knobRows({ kind: 'off', text: 'down' }, saved)).toEqual([]);
    expect(knobRows(reported(), saved)).toEqual([]);
  });

  it('takes the range from the table and the reset value from the server’s default, else the table’s', () => {
    const line: CheckLine = {
      kind: 'ok',
      models: 1,
      knobs: [{ key: 'temperature', default: 1 }, { key: 'topP' }],
    };
    const [temperature, topP] = knobRows(line, saved);

    expect(temperature).toMatchObject({ min: 0, max: 2, step: 0.05, value: 0.4, reset: 1 });
    // never set: the slider rests at the reset value
    expect(topP).toMatchObject({ min: 0, max: 1, step: 0.01, value: 0.95, reset: 0.95 });
  });
});

describe('the patch a slider sends', () => {
  const rowOf = (key: 'temperature' | 'topP' | 'topK'): KnobRow => {
    const row = knobRows(reported('temperature', 'topP', 'topK'), saved).find(
      (one) => one.key === key,
    );
    if (row === undefined) {
      throw new Error(`no row for ${key}`);
    }
    return row;
  };

  it('is the temperature alone for the temperature', () => {
    expect(knobPatch(rowOf('temperature'), 0.9, saved, 'llm-2')).toEqual({ temperature: 0.9 });
  });

  it('keeps the other values set for the server and adds the one moved, for the server of the page by its id', () => {
    expect(knobPatch(rowOf('topP'), 0.5, saved, 'llm-2')).toEqual({
      serverSampling: { id: 'llm-2', sampling: { topK: 12, topP: 0.5 } },
    });
  });

  it('forgets a value moved back to the reset one, so nothing nobody moved is sent', () => {
    expect(knobPatch(rowOf('topK'), rowOf('topK').reset, saved, 'llm-2')).toEqual({
      serverSampling: { id: 'llm-2', sampling: {} },
    });
  });
});
