import { describe, expect, it } from 'vitest';

import {
  childBaseName,
  copyName,
  frameBaseName,
  joinWindows,
  modelShortName,
  pickFreeName,
} from './frame-name.ts';

describe('frame names', () => {
  it('uses the short name, else the id without punctuation', () => {
    expect(modelShortName({ id: 'some-model-2.1', short: 'sm21' })).toBe('sm21');
    expect(modelShortName({ id: 'some-model-2.1' })).toBe('somemodel21');
  });

  it('builds <topic>_<model>_<profile>_s<seed>', () => {
    expect(frameBaseName('red-scarf', 'qwen21', 'sketch', 201)).toBe(
      'red-scarf_qwen21_sketch_s201',
    );
    expect(frameBaseName('red-scarf', 'qwen21', 'standard', 201)).not.toBe(
      frameBaseName('red-scarf', 'qwen21', 'sketch', 201),
    );
  });

  it('appends _v2, _v3 on a clash, never reusing a name', async () => {
    const taken = new Set(['a_x_sketch_s1', 'a_x_sketch_s1_v2']);

    expect(await pickFreeName('a_x_sketch_s1', (name) => taken.has(name))).toBe('a_x_sketch_s1_v3');
    expect(await pickFreeName('a_x_sketch_s2', (name) => taken.has(name))).toBe('a_x_sketch_s2');
    expect(await pickFreeName('a_x_sketch_s1', (name) => Promise.resolve(taken.has(name)))).toBe(
      'a_x_sketch_s1_v3',
    );
  });

  it('names a post-processed child <source>_<suffix>, keeping any _vN and dropping the folder and extension', () => {
    expect(childBaseName('E:\\out\\red-scarf\\red-scarf_qwen21_s201.png', 'upscale-2048')).toBe(
      'red-scarf_qwen21_s201_2048',
    );
    expect(childBaseName('E:\\out\\t\\t_stub_s1_v2.PNG', 'upscale-2048')).toBe('t_stub_s1_v2_2048');
    expect(childBaseName('E:\\out\\t\\t_stub_s1.png', 'cutout')).toBe('t_stub_s1_cutout');
  });

  it('joins Windows paths without doubled separators', () => {
    expect(joinWindows('E:\\out\\', 'thread', '_refs\\')).toBe('E:\\out\\thread\\_refs');
    expect(joinWindows('E:/out', '/a/', 'b.png')).toBe('E:\\out\\a\\b.png');
  });
});

describe('copyName', () => {
  it('appends _copy and strips an earlier copy suffix, so a copy of a copy is never _copy_copy', () => {
    expect(copyName('red-scarf_qwen21_s201')).toBe('red-scarf_qwen21_s201_copy');
    expect(copyName('red-scarf_qwen21_s201_copy')).toBe('red-scarf_qwen21_s201_copy');
    expect(copyName('red-scarf_qwen21_s201_copy_v12')).toBe('red-scarf_qwen21_s201_copy');
    // a version of the original keeps its suffix; only a copy's own is stripped
    expect(copyName('a_s1_v2')).toBe('a_s1_v2_copy');
    expect(copyName('a_copyright')).toBe('a_copyright_copy');
  });
});
