import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { startFailureOf } from './problems.ts';

const refusal = (problems: unknown, code = 'INVALID_INPUT'): Error =>
  Object.assign(new Error('uv is not on PATH'), { code, data: { problems } });

describe('startFailureOf', () => {
  it("reads a refusal with typed problems as one line each, never the studio's English", () => {
    const error = refusal([
      { kind: 'tool-missing', tool: 'uv' },
      { kind: 'space', drive: 'E:', needGb: 4 },
    ]);
    expect(startFailureOf(error)).toEqual({
      kind: 'refused',
      lines: [
        w().web.entities.environment.problems.toolMissing('uv'),
        w().web.entities.environment.problems.space('E:', '4GB'),
      ],
      way: 'install-tool',
    });
  });

  it.each([
    [{ kind: 'tool-old', tool: 'uv', minimum: '0.11.0' }, 'install-tool'],
    [{ kind: 'space', drive: 'E:', needGb: 4 }, 'free-space'],
    [{ kind: 'place' }, 'other-folder'],
    [{ kind: 'resources' }, 'reinstall-app'],
  ] as const)('names the way out of %j: %s', (problem, way) => {
    expect(startFailureOf(refusal([problem]))).toMatchObject({ kind: 'refused', way });
  });

  it('reads CONFLICT as a conflict', () => {
    expect(startFailureOf(refusal(undefined, 'CONFLICT'))).toEqual({ kind: 'conflict' });
  });

  it('reads anything else as no answer, or as a failure when the studio did answer', () => {
    const silent = { kind: 'unreachable', text: 'Бекенд не відповідає' };
    const answered = { kind: 'unreachable', text: 'Не вдалося' };
    expect(startFailureOf(new Error('network'))).toEqual(silent);
    expect(startFailureOf(null)).toEqual(silent);
    expect(startFailureOf(refusal([], 'INVALID_INPUT'))).toEqual(answered);
    expect(startFailureOf(refusal([{ kind: 'unknown' }]))).toEqual(answered);
    expect(startFailureOf(refusal([{ kind: 'place' }], 'INTERNAL'))).toEqual(answered);
  });
});
