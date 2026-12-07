import { describe, expect, it } from 'vitest';

import { nothingWritten, writerGateOf } from './writer-gate.ts';

import type { WriterGateFacts } from './writer-gate.ts';

const open: WriterGateFacts = {
  missing: null,
  onPc: true,
  busy: false,
  empty: false,
  label: 'Write a prompt',
};

describe('whether ✦ takes a press', () => {
  it('takes it when there is something to write from and the assistant is free', () => {
    expect(writerGateOf(open)).toEqual({ refused: false, tip: 'Write a prompt' });
  });

  it('refuses it while the assistant has a job, with the state in the tooltip', () => {
    expect(writerGateOf({ ...open, busy: true, label: 'Writing a prompt' })).toEqual({
      refused: true,
      tip: 'Writing a prompt',
    });
  });

  it('refuses it over nothing written, and says what to do', () => {
    expect(writerGateOf({ ...open, empty: true })).toEqual({
      refused: true,
      tip: nothingWritten(),
    });
  });

  it('keeps the press that opens the assistant section on the PC, and refuses it on another device', () => {
    const missing = { ...open, missing: 'No models' };
    expect(writerGateOf(missing)).toEqual({ refused: false, tip: 'No models' });
    expect(writerGateOf({ ...missing, onPc: false }).refused).toBe(true);
  });
});
