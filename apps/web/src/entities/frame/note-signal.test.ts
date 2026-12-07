import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { useNoteSignal } from './note-signal.ts';

import type { Turn } from '@onart/contracts';

const note = (author: string, id = 'trn_0000000001'): Turn =>
  ({
    kind: 'note',
    id,
    projectId: 'prj_0000000001',
    threadId: 'thr_0000000001',
    author,
    message: 'hi',
    createdAt: '2026-10-17T10:00:00.000Z',
  }) as Turn;

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('the note signal', () => {
  it('counts an agent’s note and keeps the newest one', () => {
    const signal = useNoteSignal();
    expect(signal.seq).toBe(0);
    signal.note(note('agent:claude', 'trn_0000000001'));
    signal.note(note('agent:claude', 'trn_0000000002'));
    expect(signal.seq).toBe(2);
    expect(signal.latest).toEqual({
      id: 'trn_0000000002',
      projectId: 'prj_0000000001',
      author: 'agent:claude',
    });
  });

  it('ignores the user’s notes and every other kind of turn', () => {
    const signal = useNoteSignal();
    signal.note(note('user'));
    signal.note({ ...note('agent:claude'), kind: 'generate' } as unknown as Turn);
    expect(signal.seq).toBe(0);
    expect(signal.latest).toBeNull();
  });
});
