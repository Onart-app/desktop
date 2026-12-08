import { describe, expect, it } from 'vitest';

import { makeOutputRootJudge, makeOutputRootPolicy } from './output-root-policy.ts';

const rules = {
  drives: ['C:'],
  folders: [
    { path: 'D:\\Models', what: 'a model folder' },
    { path: 'E:\\Engine\\', what: "the engine's folder" },
  ],
};

describe('makeOutputRootPolicy', () => {
  const policy = makeOutputRootPolicy(rules);

  it('accepts a folder elsewhere, also one that only shares a prefix', () => {
    expect(policy('E:\\Gallery\\one')).toBeUndefined();
    expect(policy('D:\\Models-extra')).toBeUndefined();
  });

  it('refuses the system drive, also its bare root, whatever the case and slash', () => {
    for (const root of ['C:\\Gallery', 'c:/gallery', 'C:\\', 'C:']) {
      expect(policy(root)).toMatch(/^The output root .* is on drive C:/);
    }
  });

  it('refuses a folder in or equal to a forbidden one, naming it', () => {
    expect(policy('d:\\models\\sub')).toMatch(/lies in a model folder \(D:\\Models\)/);
    expect(policy('E:\\Engine')).toMatch(/the engine's folder/);
    expect(policy('D:\\Models')).toMatch(/frames must not go there/);
  });

  it('speaks of the subject and ends the line as it is told to', () => {
    const models = makeOutputRootPolicy({
      ...rules,
      subject: 'the models folder',
      tail: 'model files must not go there',
    });
    expect(models('C:\\M')).toMatch(/^The models folder C:\\M is on drive C:/);
    expect(models('E:\\Engine\\m')).toBe(
      "The models folder E:\\Engine\\m lies in the engine's folder (E:\\Engine\\); model files must not go there",
    );
  });
});

describe('makeOutputRootJudge', () => {
  const judge = makeOutputRootJudge({
    drives: ['C:'],
    folders: [
      { path: 'D:\\Models', what: 'a model folder', kind: 'models' },
      { path: 'E:\\Misc', what: 'a folder' },
    ],
  });

  it('types the refusal: the system drive, or inside a folder with its kind', () => {
    expect(judge('C:\\Gallery')).toMatchObject({ reason: 'system-drive' });
    expect(judge('d:\\models\\sub')).toMatchObject({ reason: 'inside', what: 'models' });
    expect(judge('E:\\Misc\\x')).toEqual({
      message: expect.stringContaining('lies in a folder') as string,
      reason: 'inside',
      what: undefined,
      at: 'E:\\Misc',
    });
    expect(judge('F:\\Free')).toBeUndefined();
  });
});
