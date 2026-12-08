import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { assistantGapOf } from './assistant-gap.ts';

import type { LlmServerStatus, MemoryPart } from '@onart/contracts';

const server = (over: Partial<LlmServerStatus>): LlmServerStatus => ({
  source: 'studio',
  state: 'ready',
  since: '2026-01-01T00:00:00.000Z',
  ...over,
});

/** The memory's row of the assistant: out of memory under a manual type, unless said otherwise. */
const part = (over: Partial<MemoryPart> = {}): MemoryPart =>
  ({ role: 'llm', state: 'absent', auto: false, parked: false, ...over }) as MemoryPart;

const cell = { empty: null, notSetUp: false, reason: null };

describe('why the assistant cannot answer', () => {
  const words = () => w().web.features.compose.helper;

  it('is nothing while the studio answers, and while nothing has been read yet', () => {
    expect(
      assistantGapOf({ cell, server: server({}), part: part({ state: 'loaded' }) }),
    ).toBeNull();
    expect(assistantGapOf({ cell: null, server: undefined, part: undefined })).toBeNull();
  });

  it('says a failed start with the cell’s own reason, as a failure the bell keeps', () => {
    const reason = 'the cell’s words for a failed start';
    expect(
      assistantGapOf({
        cell: { ...cell, reason },
        server: server({ state: 'failed', reason: 'out-of-memory' }),
        part: part({ state: 'failed' }),
      }),
    ).toEqual({ kind: 'failed', text: reason, failed: true });
  });

  it('says an assistant out of memory under a manual type, and none under «Автоматично» or while parked', () => {
    expect(assistantGapOf({ cell, server: server({ state: 'stopped' }), part: part() })).toEqual({
      kind: 'absent',
      text: words().notLoaded,
      failed: false,
    });
    expect(
      assistantGapOf({ cell, server: server({ state: 'stopped' }), part: part({ auto: true }) }),
    ).toBeNull();
    expect(
      assistantGapOf({ cell, server: server({ state: 'stopped' }), part: part({ parked: true }) }),
    ).toBeNull();
  });

  it('says no model and no engine', () => {
    expect(
      assistantGapOf({ cell, server: server({ state: 'no-model' }), part: undefined })?.text,
    ).toBe(words().noModel);
    expect(
      assistantGapOf({ cell, server: server({ state: 'no-engine' }), part: undefined })?.text,
    ).toBe(words().noEngine);
  });

  it('says what the cell lacks before anything else', () => {
    expect(
      assistantGapOf({
        cell: { empty: 'No connection', notSetUp: false, reason: null },
        server: server({ source: 'external', state: 'stopped' }),
        part: undefined,
      }),
    ).toEqual({ kind: 'unset', text: `${w().common.assistant}: no connection`, failed: false });
  });
});
