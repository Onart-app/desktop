import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import {
  GEMMA_ID,
  QWEN_ID,
  gemmaModel,
  llmModel,
  stoppedServer,
} from '../../testing/llm-catalog.ts';
import { helperCell } from './helper-cell.ts';

import type { CheckLine } from './check-line.ts';

const MODELS = [
  llmModel(),
  gemmaModel(),
  llmModel('broken.gguf', { name: 'Broken', broken: true }),
];
const OK: CheckLine = { kind: 'ok', models: 2 };
const OFF: CheckLine = { kind: 'off', text: 'Немає зʼєднання' };
const NONE: CheckLine = { kind: 'none' };

/** The cell's input with the switch off (the studio's own helper). */
const studio = (over: Partial<Parameters<typeof helperCell>[1]> = {}) => ({
  source: 'studio' as const,
  active: QWEN_ID,
  server: undefined,
  check: NONE,
  listed: [],
  model: undefined,
  ...over,
});
/** The cell's input with the switch on. */
const other = (over: Partial<Parameters<typeof helperCell>[1]> = {}) =>
  studio({ source: 'external', model: 'llama-3', ...over });

describe('helperCell: the switch is off', () => {
  it('lists the models on this PC that can run by name, with no «Інший сервер» row', () => {
    const cell = helperCell(MODELS, studio());
    expect(cell).toMatchObject({ external: false, value: QWEN_ID, empty: null });
    expect(cell.choices.map((choice) => choice.id)).toEqual([GEMMA_ID, QWEN_ID]);
  });

  it('answers with the active model and says the server state as a reason', () => {
    expect(
      helperCell(
        MODELS,
        studio({ active: GEMMA_ID, server: stoppedServer({ state: 'starting' }) }),
      ),
    ).toMatchObject({
      value: GEMMA_ID,
      reason: `${w().common.assistant} ${w().web.entities.llm.installed.state.starting}`,
    });
    expect(
      helperCell(MODELS, studio({ active: GEMMA_ID, server: stoppedServer() })).reason,
    ).toBeNull();
  });

  it('lists two files of one model biggest first, as the status rows do', () => {
    const small = llmModel('a/small.gguf', { name: 'Same', bytes: 10 });
    const big = llmModel('a/big.gguf', { name: 'Same', bytes: 20 });
    const cell = helperCell([small, big], studio({ active: undefined }));
    expect(cell.choices.map((choice) => choice.id)).toEqual([big.id, small.id]);
  });

  it('says «Моделей немає» in the list’s place when there is nothing to run', () => {
    expect(helperCell([], studio({ active: undefined }))).toMatchObject({
      choices: [],
      value: null,
      empty: w().web.entities.llm.helperCell.noModels,
    });
  });
});

describe('helperCell: the switch is on', () => {
  it('lists the models the server returned, the stored one first when the server dropped it, and answers with the stored one', () => {
    const cell = helperCell(MODELS, other({ check: OK, listed: ['qwen3.5-9b', 'gemma-3-12b'] }));
    expect(cell).toMatchObject({ external: true, value: 'llama-3', reason: null, empty: null });
    expect(cell.choices.map((choice) => choice.id)).toEqual([
      'llama-3',
      'qwen3.5-9b',
      'gemma-3-12b',
    ]);
  });

  it('offers nothing and says «Немає зʼєднання» when the server does not answer', () => {
    expect(helperCell(MODELS, other({ check: OFF }))).toMatchObject({
      connect: true,
      choices: [],
      value: 'llama-3',
      reason: w().web.entities.llm.helperCell.noServerConnection,
      empty: w().web.entities.llm.checkLine.noConnection,
    });
  });

  it('says the assistant is not set up, not that the connection is lost, while no model was ever picked', () => {
    expect(helperCell(MODELS, other({ check: OFF, model: undefined }))).toMatchObject({
      notSetUp: true,
      value: null,
      reason: w().web.entities.llm.helperCell.notSetUp,
      empty: w().web.entities.llm.helperCell.notSetUp,
    });
  });

  it('waits for the first answer, and says when a connected server lists nothing', () => {
    expect(helperCell(MODELS, other()).empty).toBe(w().web.entities.llm.helperCell.checking);
    expect(helperCell(MODELS, other()).connect).toBe(false);
    expect(
      helperCell(MODELS, other({ check: { kind: 'ok', models: 0 }, model: undefined })),
    ).toMatchObject({ empty: w().web.entities.llm.helperCell.serverListsNone, connect: true });
  });
});
