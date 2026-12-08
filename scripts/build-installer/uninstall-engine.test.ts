import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { RESOURCE_DIR, RESOURCE_FILES } from '../../packages/infra/src/engine/install/pins.ts';

import { env, put, removeScratch, tree, world } from './uninstall-world.ts';
import { OWN_NAMES, engineEntries } from './uninstall/engine.ts';
import { weigh } from './uninstall/files.ts';
import { ROW_FIELDS, applyOffer, offerOf, rowsText } from './uninstall/offer.ts';

afterAll(removeScratch);

describe('an engine build of a folder with no marker goes by its records, and the root’s record with the last of it', () => {
  const ENGINES_MARKER = '.onart-engines-root.json';
  const own = (w: ReturnType<typeof world>): string => join(w.home, ENGINES_MARKER);

  it('names every file the install copies into a build, so a build of an older app leaves no tail', () => {
    const copied = new Set([...RESOURCE_FILES.map((file) => file.split(/[\\/]/)[0]), RESOURCE_DIR]);
    expect([...OWN_NAMES].sort()).toEqual([...copied].sort());
  });

  it('leaves nothing of ours in a build whose copies differ from the app’s, and nothing of his is touched', async () => {
    const w = world('whole', false);
    await applyOffer(w.install, env, ['engines'], w.scripts);
    const left = tree(w.home)
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => !file.startsWith('/llama/'));
    expect(left).toEqual([
      '/ComfyUI/changed.py',
      '/ComfyUI/output/his.png',
      '/custom_nodes/his-pack/node.py',
      '/notes.txt',
    ]);
  });

  it('never reaches through a junction in a build: the folder it points to keeps every file, ours by name included', async () => {
    const w = world('junction-build', false);
    const shared = join(w.top, 'shared');
    mkdirSync(shared);
    renameSync(join(w.home, 'ComfyUI'), join(shared, 'ComfyUI'));
    renameSync(join(w.home, 'custom_nodes'), join(shared, 'custom_nodes'));
    symlinkSync(join(shared, 'ComfyUI'), join(w.home, 'ComfyUI'), 'junction');
    symlinkSync(join(shared, 'custom_nodes'), join(w.home, 'custom_nodes'), 'junction');
    const before = tree(shared);
    const done = await applyOffer(w.install, env, ['engines'], w.scripts);
    expect(done.removed).toEqual(['engines']);
    expect(tree(shared)).toEqual(before);
    expect(existsSync(join(w.home, 'install.json'))).toBe(false);
  });

  it('keeps a models folder of his that is no row whole inside the ticked engines folder Onart made', async () => {
    const w = world('models-in-engine');
    const models = join(w.home, 'ComfyUI', 'models');
    const his = put(join(models, 'checkpoints', 'his.safetensors'), 'his weights');
    put(join(w.data, 'config.json'), JSON.stringify({ paths: { models } }));
    expect((await offerOf(w.install, env, w.scripts))?.items.map((item) => item.key)).not.toContain(
      'models',
    );
    const done = await applyOffer(
      w.install,
      env,
      ['gallery', 'data', 'engines', 'models'],
      w.scripts,
    );
    expect(done.removed).toContain('engines');
    expect(readFileSync(his, 'utf8')).toBe('his weights');
    expect(existsSync(join(w.home, 'install.json'))).toBe(false);
    expect(done.stayed).toContainEqual({ kind: 'others', row: 'others', folder: models });
  });

  it('keeps the record of the engines’ root and every build while another copy lists itself in it', async () => {
    const shared = world('marker-shared', false);
    const other = put(join(shared.top, 'dev', 'data', 'config.json'), '{}');
    put(own(shared), JSON.stringify({ configs: [other] }));
    const done = await applyOffer(shared.install, env, ['engines'], shared.scripts);
    expect(done.removed).toEqual([]);
    expect(existsSync(own(shared))).toBe(true);
    expect(existsSync(join(shared.home, '.venv'))).toBe(true);
  });

  it('gives up what we copied into a build an older app left with no record, and keeps the checkout and his files', () => {
    const home = join(world('unrecorded').top, 'comfy-v0.44.2');
    put(join(home, 'requirements.lock'), 'lock');
    put(join(home, 'launch.py'), 'launcher');
    put(join(home, 'custom_nodes', 'onart_ops', '__init__.py'), 'our pack');
    put(join(home, '.venv', 'Scripts', 'python.exe'), 'python-binary');
    put(join(home, 'ComfyUI', 'main.py'), 'main');
    put(join(home, 'ComfyUI', 'output', 'his.png'), 'his picture');
    put(join(home, 'notes.txt'), 'his notes');
    const listed = (engineEntries(home, join(home, 'no-resources')) ?? [])
      .map((entry) => entry.slice(home.length).replaceAll('\\', '/'))
      .sort();
    expect(listed).toEqual([
      '/.venv',
      '/custom_nodes/onart_ops',
      '/launch.py',
      '/requirements.lock',
    ]);
  });

  it('lists nothing in a folder of his that holds no node pack of ours', () => {
    const home = join(world('his-comfy').top, 'comfy');
    put(join(home, 'requirements.lock'), 'his lock');
    put(join(home, 'ComfyUI', 'main.py'), 'main');
    expect(engineEntries(home, join(home, 'no-resources'))).toBeUndefined();
  });

  it('takes the record of the engines’ root with the last build and leaves his files in the folder', async () => {
    const last = world('marker-last', false);
    put(own(last), JSON.stringify({ configs: [] }));
    await applyOffer(last.install, env, ['engines'], last.scripts);
    expect(existsSync(own(last))).toBe(false);
    expect(existsSync(join(last.home, 'notes.txt'))).toBe(true);
  });
});

describe('the page’s count never reads a file and never runs for ever', () => {
  it('lists a checkout file of the right size without reading it, and the removal still keeps it', async () => {
    const w = world('size-only', false);
    const mine = join(w.home, 'ComfyUI', 'changed.py');
    put(mine, 'new'); // the pinned list says 3 bytes of other content
    const counting = { budgetMs: 1000 };
    const listed = await offerOf(w.install, env, w.scripts, { counting, verify: false });
    const strict = await offerOf(w.install, env, w.scripts);
    expect(listed?.items.flatMap((item) => item.paths)).toContain(mine);
    expect(strict?.items.flatMap((item) => item.paths)).not.toContain(mine);
    await applyOffer(w.install, env, ['engines'], w.scripts);
    expect(existsSync(mine)).toBe(true);
  });

  it('stops a count at its time and says the size is a lower bound', () => {
    const w = world('bounded');
    const whole = weigh([w.home]);
    const cut = weigh([w.home], Date.now() - 1);
    expect(whole.partial).toBe(false);
    expect(cut.partial).toBe(true);
    expect(cut.bytes).toBeLessThan(whole.bytes);
  });

  it('writes the lower-bound mark in the field of a row that was cut', async () => {
    const w = world('mark');
    const offer = await offerOf(w.install, env, w.scripts);
    const items = (offer?.items ?? []).map((item, at) => ({ ...item, partial: at === 0 }));
    const lines = rowsText(items).subarray(2).toString('utf16le').split('\r\n');
    expect(lines[5]).toBe('1');
    expect(lines[ROW_FIELDS + 5]).toBe('');
  });
});
