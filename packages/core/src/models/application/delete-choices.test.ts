import { describe, expect, it } from 'vitest';
import { AppError } from '@onart/contracts';

import { makeManualTimers } from '../../system/testing/index.ts';
import { makeFakeRecycler, makeMemoryHolding } from '../testing/index.ts';
import { llmInventory } from './deletion-inventory.ts';
import { makeDeleteFiles } from './delete-files.ts';

/** A delete over one downloaded quant whose choice (`now`) the delete moves to `q3` and the undo puts back; `failApply` makes the move fail and `failUndo` the putting back, the error landing in `told`. */
const build = (release?: () => Promise<void>, failApply = false, failUndo = false) => {
  const told: unknown[] = [];
  const part = llmInventory([
    {
      id: 'hf/o/r/model-Q4.gguf',
      root: 'E:\\Models',
      readOnly: false,
      bytes: 10,
      projector: undefined,
      sha256: 'a'.repeat(64),
      origin: { repo: 'o/r', pairSha256: undefined },
    },
  ]);
  const holding = makeMemoryHolding();
  const choice = { now: 'q4', moved: [] as string[][] };
  const deletion = makeDeleteFiles({
    inventory: () => Promise.resolve({ ...part, busy: new Set() }),
    holding,
    recycler: makeFakeRecycler(),
    cleanup: () => Promise.resolve(),
    profilesNaming: () => [],
    changed: () => undefined,
    timers: makeManualTimers(),
    onError: (error) => {
      if (!failApply && !failUndo) {
        throw error;
      }
      told.push(error);
    },
    ...(release === undefined ? {} : { release }),
    choices: (files) => {
      choice.moved.push(files.map((file) => file.name));
      return Promise.resolve({
        apply: () => {
          if (failApply) {
            return Promise.reject(new Error('the settings could not be written'));
          }
          choice.now = 'q3';
          return Promise.resolve();
        },
        undo: () => {
          if (failUndo) {
            return Promise.reject(new Error('the settings could not be written'));
          }
          choice.now = 'q4';
          return Promise.resolve();
        },
      });
    },
  });
  return { deletion, holding, choice, told };
};

describe('makeDeleteFiles — a choice that names a deleted file', () => {
  it('moves the choice off the file in the delete itself, and the undo puts it back', async () => {
    const { deletion, choice } = build();
    const { holdId } = await deletion.deleteModel('llm', 'hf/o/r/model-Q4.gguf');
    expect(choice).toEqual({ now: 'q3', moved: [['hf/o/r/model-Q4.gguf']] });
    await deletion.undo(holdId);
    expect(choice.now).toBe('q4');
  });

  it('keeps the delete and its undo, tells the choice stayed on the file, and says so in the answer', async () => {
    const { deletion, holding, choice, told } = build(undefined, true);
    const done = await deletion.deleteModel('llm', 'hf/o/r/model-Q4.gguf');
    expect(done.choiceStuck).toBe(true);
    expect(told).toHaveLength(1);
    expect(holding.holds.size).toBe(1);
    expect(choice.now).toBe('q4');
    await deletion.undo(done.holdId);
    expect(holding.holds.size).toBe(0);
    const moved = await build().deletion.deleteModel('llm', 'hf/o/r/model-Q4.gguf');
    expect(moved.choiceStuck).toBeUndefined();
  });

  it('brings the files back and says in the answer that the choice was not put back', async () => {
    const { deletion, choice, told } = build(undefined, false, true);
    const { holdId } = await deletion.deleteModel('llm', 'hf/o/r/model-Q4.gguf');
    const back = await deletion.undo(holdId);
    expect(back.restored).toHaveLength(1);
    expect(back.choiceStuck).toBe(true);
    expect(told).toHaveLength(1);
    expect(choice.now).toBe('q3');
  });

  it('holds nothing and moves no choice when what runs on the file refuses to let it go', async () => {
    const inUse = new AppError('CONFLICT', 'in use', { details: { reason: 'in-use' } });
    const { deletion, holding, choice } = build(() => Promise.reject(inUse));
    await expect(deletion.deleteModel('llm', 'hf/o/r/model-Q4.gguf')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    expect(holding.holds.size).toBe(0);
    expect(choice.now).toBe('q4');
  });
});
