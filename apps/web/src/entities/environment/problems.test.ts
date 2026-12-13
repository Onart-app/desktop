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
    [{ kind: 'long', path: 'F:\\Studio\\comfy-v1', max: 100 }, 'other-folder'],
    [{ kind: 'folder', path: 'F:\\Studio\\comfy-v1', reason: 'drive-root' }, 'other-folder'],
  ] as const)('names the way out of %j: %s', (problem, way) => {
    expect(startFailureOf(refusal([problem]))).toMatchObject({ kind: 'refused', way });
  });

  const path = 'F:\\Studio\\comfy-v1';
  const at = 'F:\\Studio\\models';
  const folderWords = () => w().web.entities.settings.path;
  it.each([
    ['holds', 'models', () => folderWords().holds.models],
    ['inside', 'gallery', () => folderWords().inside.gallery],
    ['drive-root', undefined, () => folderWords().plain['drive-root']],
    ['not-a-folder', undefined, () => folderWords().plain['not-a-folder']],
    ['not-local', undefined, () => folderWords().plain['not-local']],
    ['no-drive', undefined, () => folderWords().noDrive('F')],
    ['system-drive', undefined, () => folderWords().systemDrive('F')],
  ] as const)(
    'words a refused engine folder (%s) from the trees, naming the folders',
    (reason, what, why) => {
      const problems = w().web.entities.environment.problems;
      const named = what === undefined ? {} : { what, at };
      const { lines } = startFailureOf(refusal([{ kind: 'folder', path, reason, ...named }])) as {
        lines: string[];
      };
      expect(lines).toEqual([
        what === undefined ? problems.folder(path, why()) : problems.folderAt(path, why(), at),
      ]);
    },
  );

  it('reads CONFLICT as a conflict', () => {
    expect(startFailureOf(refusal(undefined, 'CONFLICT'))).toEqual({ kind: 'conflict' });
  });

  it('reads anything else as no answer, or as a failure when the studio did answer', () => {
    const silent = { kind: 'unreachable', text: 'Бекенд не відповідає' };
    const answered = { kind: 'unreachable', text: 'Не вдалося виконати' };
    expect(startFailureOf(new Error('network'))).toEqual(silent);
    expect(startFailureOf(null)).toEqual(silent);
    expect(startFailureOf(refusal([], 'INVALID_INPUT'))).toEqual(answered);
    expect(startFailureOf(refusal([{ kind: 'unknown' }]))).toEqual(answered);
    expect(startFailureOf(refusal([{ kind: 'place' }], 'INTERNAL'))).toEqual(answered);
  });
});
