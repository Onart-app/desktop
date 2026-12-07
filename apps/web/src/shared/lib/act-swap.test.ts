import { describe, expect, it } from 'vitest';

import { swapFlips } from './act-swap.ts';

/** A value the swap reads and writes. */
function cell(value: string) {
  const state = { value };
  return {
    state,
    io: {
      read: () => Promise.resolve(state.value),
      write: (next: string) => {
        state.value = next;
      },
    },
  };
}

describe('swapFlips', () => {
  it('writes the replaced value and brings back what it found, whatever stands in between', async () => {
    const { state, io } = cell('C');
    const { undo, redo } = swapFlips('A', io);
    await undo();
    expect(state.value).toBe('A');
    state.value = 'D';
    await redo();
    expect(state.value).toBe('C');
    await undo();
    expect(state.value).toBe('A');
  });
});
