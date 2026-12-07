import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { renderModelPaths, writeModelPaths } from './model-paths.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const spec = {
  roots: ['C:\\a\\models', "D:\\it's\\models"],
  extraLoraFolders: ['E:\\drop'],
  customNodes: 'E:\\MyStudio\\engines\\comfy\\custom_nodes',
};

/** The lines of the section named `name`, up to the next blank line. */
const sectionOf = (text: string, name: string): string =>
  text.split('\n\n').find((block) => block.startsWith(`${name}:`)) ?? '';

describe('renderModelPaths', () => {
  it('lists every root, the drop folder and custom_nodes', () => {
    const text = renderModelPaths(spec);
    expect(sectionOf(text, 'root_0')).toContain(String.raw`base_path: 'C:\a\models'`);
    expect(sectionOf(text, 'root_1')).toContain(String.raw`base_path: 'D:\it''s\models'`);
    expect(sectionOf(text, 'lora_0')).toContain(String.raw`base_path: 'E:\drop'`);
    expect(text).toContain(String.raw`custom_nodes: 'E:\MyStudio\engines\comfy\custom_nodes'`);
  });

  it('tells the engine of the folders beyond the models it runs, in each root, with their aliases', () => {
    const text = renderModelPaths(spec);
    for (const root of ['root_0', 'root_1']) {
      const section = sectionOf(text, root);
      expect(section).toContain('  clip_vision: clip_vision');
      expect(section).toContain('  controlnet: |\n    controlnet\n    t2i_adapter');
      expect(section).toContain('  diffusion_models: |\n    diffusion_models\n    unet');
    }
  });
});

describe('writeModelPaths', () => {
  it('replaces the file atomically and leaves no temp file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'paths-'));
    dirs.push(dir);
    const file = join(dir, 'sub', 'extra_model_paths.yaml');
    await writeModelPaths(file, spec);
    await writeModelPaths(file, { ...spec, roots: ['C:\\only'] });
    const text = await readFile(file, 'utf8');
    expect(text).toContain("base_path: 'C:\\only'");
    expect(text).not.toContain('root_1');
    expect(await readdir(join(dir, 'sub'))).toEqual(['extra_model_paths.yaml']);
  });
});
