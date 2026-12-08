import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { llmModel } from '../../testing/llm-catalog.ts';
import {
  deleteBlock,
  deleteFileBlock,
  deleteRefusalText,
  fateHint,
  fateToast,
  helperCallOf,
  keptNote,
  quantFate,
} from './delete-words.ts';

describe('why «Видалити» is disabled', () => {
  const ctx = { busyModels: new Set(['flux-schnell']) };

  it('names a job that uses the model, and nothing else', () => {
    expect(deleteBlock('model', 'flux-schnell', ctx)).toBe(w().web.features.modelDelete.busyReason);
    expect(deleteBlock('model', 'z-image-turbo', ctx)).toBeNull();
    expect(deleteBlock('llm', 'g\\gemma.gguf', ctx)).toBeNull();
    // a model id that a job uses is no LLM id, nor a LoRA name
    expect(deleteBlock('lora', 'flux-schnell', ctx)).toBeNull();
  });

  it('blocks a model with a file on the download chain, per kind', () => {
    const downloading = { model: new Set(['flux-schnell']), llm: new Set(['hf/o/r/m.gguf']) };
    const { downloadingReason } = w().web.features.modelDelete;
    expect(deleteBlock('model', 'flux-schnell', { ...ctx, downloading })).toBe(downloadingReason);
    expect(deleteBlock('llm', 'hf/o/r/m.gguf', { ...ctx, downloading })).toBe(downloadingReason);
    expect(deleteBlock('lora', 'flux-schnell', { ...ctx, downloading })).toBeNull();
  });

  it('blocks the file a call of the assistant runs on, saying what the assistant does, and no other file', () => {
    const helper = w().web.widgets.cParamsPanel.helper;
    const writing = helperCallOf([{ kind: 'prompt', state: 'running' }], 'hf/o/r/q6.gguf');
    expect(deleteBlock('llm', 'hf/o/r/q6.gguf', { ...ctx, helperCall: writing })).toBe(
      helper.writes,
    );
    expect(deleteBlock('llm', 'hf/o/r/q4.gguf', { ...ctx, helperCall: writing })).toBeNull();
    const reading = helperCallOf([{ kind: 'describe', state: 'running' }], 'hf/o/r/q6.gguf');
    expect(deleteBlock('llm', 'hf/o/r/q6.gguf', { ...ctx, helperCall: reading })).toBe(
      helper.reads,
    );
  });

  it('names a call only while it holds the lane: a waiting call, a load and a call that has ended name none', () => {
    const waiting = [{ kind: 'prompt', state: 'waiting' }] as const;
    const loading = [{ kind: 'load', state: 'running' }] as const;
    const ended = [{ kind: 'prompt', state: 'releasing' }] as const;
    for (const tasks of [waiting, loading, ended, []]) {
      expect(helperCallOf(tasks, 'hf/o/r/q6.gguf')).toBeUndefined();
    }
    expect(helperCallOf([{ kind: 'prompt', state: 'running' }], undefined)).toBeUndefined();
  });

  it('blocks a file only by its own download, and by a job that uses its model', () => {
    const files = new Set(['qwen/diffusion/int4']);
    const words = w().web.features.modelDelete;
    expect(deleteFileBlock('qwen', 'qwen/diffusion/int4', { ...ctx, files })).toBe(
      words.downloadingReason,
    );
    expect(deleteFileBlock('qwen', 'qwen/diffusion/int8', { ...ctx, files })).toBeNull();
    expect(deleteFileBlock('flux-schnell', 'flux-schnell/diffusion/a', { ...ctx, files })).toBe(
      words.busyReason,
    );
  });

  it('lets a file the job does not load go while the job runs on its model', () => {
    const files = new Set<string>();
    const words = w().web.features.modelDelete;
    const busy = (loaded: boolean) =>
      deleteFileBlock('flux-schnell', 'flux-schnell/diffusion/a', { ...ctx, files }, loaded);
    expect(busy(true)).toBe(words.busyReason);
    expect(busy(false)).toBeNull();
  });

  it('reads a refusal by its typed reason, never by the studio’s English message', () => {
    const refused = (reason: string) =>
      Object.assign(new Error('English words'), { code: 'CONFLICT', data: { reason } });
    const words = w().web.features.modelDelete;
    expect(deleteRefusalText(refused('busy'))).toBe(words.busyReason);
    expect(deleteRefusalText(refused('downloading'))).toBe(words.downloadingReason);
    expect(deleteRefusalText(new Error('boom'))).toBe(w().common.backendSilent);
  });
});

describe('what deleting a quant does to its model’s choice', () => {
  const quant = (id: string, label: string, bytes: number) =>
    llmModel(id, { quant: label, bytes, origin: { repo: 'o/r', revision: 'a', url: 'https://x' } });
  const [q8, q6, q4] = [quant('q8', 'Q8_0', 8), quant('q6', 'Q6_K', 6), quant('q4', 'Q4_K_M', 4)];
  const words = w().web.features.modelDelete;

  it('names the quant that becomes chosen, the assistant left with none, or nothing', () => {
    expect(fateHint(quantFate([q8, q6, q4], q6, new Set(['q6']), true))).toBe(
      `${w().common.delete} · ${words.becomesChosen('Q4_K_M')}`,
    );
    expect(fateToast(quantFate([q6], q6, new Set(['q6']), true))).toBe(
      `${words.modelDeleted} | ${words.assistantEmpty}`,
    );
    expect(quantFate([q6], q6, new Set(['q6']), false)).toBeNull();
    expect(quantFate([q8, q6, q4], q6, new Set(['q8']), true)).toBeNull();
  });
});

describe('what stayed because another model needs it', () => {
  it('counts the shared files and names the models once, with the files in the hover', () => {
    const note = keptNote([
      { name: 'ae.safetensors', by: ['FLUX.1 schnell', 'FLUX.1 Krea'], why: 'shared' },
      { name: 't5xxl.safetensors', by: ['FLUX.1 schnell'], why: 'shared' },
      { name: 'hand.safetensors', by: [], why: 'not-ours' },
    ]);
    expect(note?.text).toBe(w().web.features.modelDelete.keptShared(2, 'FLUX.1 schnell +1'));
    expect(note?.title).toBe(
      'ae.safetensors: FLUX.1 schnell, FLUX.1 Krea\nt5xxl.safetensors: FLUX.1 schnell',
    );
  });
});
