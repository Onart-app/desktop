import { describe, expect, it } from 'vitest';

import { syncAnswer } from './sync-answer.ts';

describe('the answer to a synchronous call', () => {
  it('is the handler’s own answer', () => {
    expect(
      syncAnswer(
        () => ({ look: 'kept' }),
        () => undefined,
      ),
    ).toEqual({ look: 'kept' });
  });

  it('is null when the handler throws, and the failure is reported', () => {
    const reported: unknown[] = [];
    const answer = syncAnswer(
      () => {
        throw new Error('no frame');
      },
      (error) => reported.push(error),
    );
    expect(answer).toBeNull();
    expect(reported).toHaveLength(1);
  });

  it('is null even when the report itself throws', () => {
    const answer = syncAnswer(
      () => {
        throw new Error('no frame');
      },
      () => {
        throw new Error('log closed');
      },
    );
    expect(answer).toBeNull();
  });
});
