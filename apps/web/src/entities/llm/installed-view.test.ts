import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import {
  GEMMA_ID,
  QWEN_ID,
  gemmaModel,
  llmModel,
  stoppedServer,
} from '../../testing/llm-catalog.ts';
import {
  fileNameOf,
  installedFacts,
  installedRows,
  modelsOf,
  statusLine,
} from './installed-view.ts';

const OFF = { text: 'no connection', off: true };
const ON = { text: 'connected, 3 models', off: false };

describe('installedRows', () => {
  const models = [gemmaModel(), llmModel()];

  it('puts the active model first, then sorts by name, then by size', () => {
    const rows = installedRows(models, { source: 'studio', active: QWEN_ID, server: undefined });
    expect(rows.map((row) => row.id)).toEqual([QWEN_ID, GEMMA_ID]);
    expect(rows[0]?.active).toBe(true);
    const second = installedRows(models, { source: 'studio', active: GEMMA_ID, server: undefined });
    expect(second.map((row) => row.id)).toEqual([GEMMA_ID, QWEN_ID]);
    const twins = [
      llmModel('a.gguf', { name: 'Same', bytes: 1 }),
      llmModel('b.gguf', { name: 'Same', bytes: 5 }),
    ];
    expect(
      installedRows(twins, { source: 'external', active: undefined, server: undefined }).map(
        (row) => row.id,
      ),
    ).toEqual(['b.gguf', 'a.gguf']);
  });

  it('has no active row while another server answers the helper', () => {
    const rows = installedRows(models, { source: 'external', active: QWEN_ID, server: undefined });
    expect(rows.some((row) => row.active)).toBe(false);
    // with none active the order is the names': Gemma before Qwen
    expect(rows.map((row) => row.id)).toEqual([GEMMA_ID, QWEN_ID]);
  });

  it("gives the active row the server's state as a word, and «Спробувати знову» when the start failed", () => {
    const at = (server: ReturnType<typeof stoppedServer>) =>
      installedRows(models, { source: 'studio', active: QWEN_ID, server })[0];
    expect(at(stoppedServer())).toMatchObject({ word: null, trailing: 'tune' });
    const { state } = w().web.entities.llm.installed;
    expect(at(stoppedServer({ state: 'waiting' }))?.word).toBe(state.waiting);
    expect(at(stoppedServer({ state: 'starting' }))?.word).toBe(state.starting);
    expect(at(stoppedServer({ state: 'failed', reason: 'out-of-memory' }))).toMatchObject({
      word: state.failed,
      hint: w().web.entities.llm.startFailures['out-of-memory'],
      trailing: 'restart',
    });
    // the other rows are not the server's concern
    const other = installedRows(models, {
      source: 'studio',
      active: QWEN_ID,
      server: stoppedServer({ state: 'failed' }),
    })[1];
    expect(other).toMatchObject({ word: null, trailing: 'tune' });
  });

  it('adds the size of the projector to the size column', () => {
    const [row] = installedRows([llmModel()], {
      source: 'studio',
      active: QWEN_ID,
      server: undefined,
    });
    expect(row?.size).toBe('3,8GB');
  });
});

describe('installedFacts', () => {
  it('leads with «пошкоджено» as a mark and leaves the quant out when the file has none', () => {
    expect(installedFacts(llmModel(QWEN_ID, { broken: true, quant: '', vision: false }))).toEqual({
      parts: [
        w().web.entities.llm.installed.broken,
        '8k',
        w().web.shared.lib.hubWords.placedByHand,
      ],
      marks: 1,
    });
  });
});

describe('statusLine', () => {
  const line = (server: Parameters<typeof statusLine>[0]['server'], external = ON) =>
    statusLine({ source: 'studio', server, external });
  const quiet = { parts: [], alert: false };

  it('says nothing of the chosen model while the server sleeps, waits, starts or answers', () => {
    for (const state of ['stopped', 'waiting', 'starting', 'ready'] as const) {
      expect(line(stoppedServer({ state }))).toEqual(quiet);
    }
    expect(line(stoppedServer({ state: 'no-model' }))).toEqual(quiet);
    expect(line(undefined)).toEqual(quiet);
  });

  it('says a failed start with its reason, and a studio with no engine', () => {
    const { startFailures } = w().web.entities.llm;
    expect(line(stoppedServer({ state: 'failed', reason: 'out-of-memory' }))).toEqual({
      parts: [startFailures.other, startFailures['out-of-memory']],
      alert: true,
    });
    expect(line(stoppedServer({ state: 'failed' })).parts).toEqual([startFailures.other]);
    expect(line(stoppedServer({ state: 'failed', reason: 'other' })).parts).toEqual([
      startFailures.other,
    ]);
    expect(line(stoppedServer({ state: 'no-engine' }))).toEqual({
      parts: [w().web.entities.llm.installed.noEngine],
      alert: true,
    });
  });

  it('names the other server only when it does not answer', () => {
    expect(statusLine({ source: 'external', server: undefined, external: ON })).toEqual(quiet);
    expect(statusLine({ source: 'external', server: undefined, external: OFF })).toEqual({
      parts: [w().web.shared.ui.menu.otherServer, OFF.text],
      alert: true,
    });
  });
});

describe('fileNameOf', () => {
  it('takes the last segment of an id with either slash', () => {
    expect(fileNameOf(GEMMA_ID)).toBe('gemma-4-E4B-it-Q4_K_M.gguf');
    expect(fileNameOf('a/b/c.gguf')).toBe('c.gguf');
    expect(fileNameOf(QWEN_ID)).toBe(QWEN_ID);
  });
});

describe('the models of a repo', () => {
  const gemma = gemmaModel();
  const second = llmModel('hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q8_0.gguf', {
    ...gemma,
    id: 'hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q8_0.gguf',
    quant: 'Q8_0',
    bytes: gemma.bytes * 2,
  });
  const qwen = llmModel();

  it('lists the models that came from the repo, the biggest first', () => {
    expect(
      modelsOf([qwen, gemma, second], 'unsloth/gemma-4-E4B-it-GGUF').map((m) => m.quant),
    ).toEqual(['Q8_0', 'Q4_K_M']);
  });

  it("counts a file placed by hand that the hub names as a quant of the repo as the repo's", () => {
    const placed = llmModel('Other-Q6_K.gguf', { quant: 'Q6_K' });
    expect(modelsOf([placed, gemma], 'unsloth/Qwen3.5-4B-GGUF', [placed.id])).toEqual([placed]);
    expect(modelsOf([placed, gemma], 'unsloth/Qwen3.5-4B-GGUF')).toEqual([]);
  });
});
