import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, parse, relative } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterAll, describe, expect, it } from 'vitest';

import { OWNED_FOLDER_FILE } from '../../packages/infra/src/files/owned-folder.ts';

import { bytesOf, env, mark, put, removeScratch, tree, world } from './uninstall-world.ts';
import {
  ROW_FIELDS,
  applyOffer,
  keysOf,
  offerOf,
  removalOffer,
  removeTicked,
  rowsText,
} from './uninstall/offer.ts';
import type { Stayed } from './uninstall/offer.ts';
import { MADE_MARKER } from './uninstall/records.ts';
import { pruneUp, weigh } from './uninstall/files.ts';

afterAll(removeScratch);

type World = ReturnType<typeof world>;

const ROWS = ['program', 'gallery', 'data', 'engines', 'models'];
/** Every row of the page ticked, as a default uninstall leaves them. */
const ALL = ROWS;

/** The files of the world that are not the program's, the pointer's included: what is left of Onart outside its install folder. */
const outsideInstall = (w: World): string[] =>
  tree(w.top).filter(
    (file) => !file.startsWith(join('\\', 'install')) && !file.includes('scripts'),
  );

describe('the rows of the page', () => {
  it('lists the five places with their folders in order, each counted once, the engines named', async () => {
    const w = world('rows-all');
    const offer = await offerOf(w.install, env, w.scripts);
    expect(offer?.items.map((item) => [item.key, item.where])).toEqual([
      ['program', w.install],
      ['gallery', w.gallery],
      ['data', w.data],
      ['engines', w.home],
      ['models', w.models],
    ]);
    const items = offer?.items ?? [];
    expect(
      items.every((item) => item.bytes > 0 && !item.unmarked && item.keptBy === undefined),
    ).toBe(true);
    expect(items.find((item) => item.key === 'engines')?.names).toBe('ComfyUI, llama.cpp');
    // the gallery lies inside the data folder and the engine and models beside it: no byte is counted in two rows
    const everything = weigh([w.install, w.root]).bytes;
    expect(items.reduce((sum, item) => sum + item.bytes, 0)).toBe(everything);
  });

  it('lists only the program and the data on a fresh install, where the studio made no other folder yet', async () => {
    const w = world('rows-fresh');
    for (const folder of [w.gallery, w.home, w.models]) rmSync(folder, { recursive: true });
    const offer = await offerOf(w.install, env, w.scripts);
    expect(offer?.items.map((item) => item.key)).toEqual(['program', 'data']);
  });

  it('says a folder without the marker holds only what Onart made, and offers nothing in it without a record', async () => {
    const w = world('rows-unmarked', false);
    const offer = await offerOf(w.install, env, w.scripts);
    const byKey = new Map(offer?.items.map((item) => [item.key, item]));
    const unmarked = (['gallery', 'engines', 'models'] as const).map(
      (key) => byKey.get(key)?.unmarked,
    );
    expect(unmarked).toEqual([true, true, true]);
    expect(byKey.get('data')?.unmarked).toBe(false);
    // a folder of his with no record of ours in it is no row
    const his = world('rows-his', false);
    rmSync(join(his.data, 'projects', 'harbour', 'frame.png'));
    rmSync(join(his.data, 'projects', 'harbour', 'frame.json'));
    expect(
      (await offerOf(his.install, env, his.scripts))?.items.map((item) => item.key),
    ).not.toContain('gallery');
  });
});

describe('what a tick removes', () => {
  it('removes nothing when nothing is ticked, when only the program is, or when the key is no row', async () => {
    const w = world('none');
    // an empty folder Onart made is no row, and stays too
    rmSync(w.models, { recursive: true });
    mark(w.models);
    const before = tree(w.top);
    for (const keys of [[], ['program'], [w.models, w.gallery, '..', 'engine', 'cache']]) {
      expect((await applyOffer(w.install, env, keys, w.scripts)).removed).toEqual([]);
    }
    expect(tree(w.top)).toEqual(before);
  });

  it('an unticked row keeps every file: the gallery inside the data folder stays byte for byte when the data goes', async () => {
    const w = world('unticked');
    // an empty project folder the studio made inside the gallery, which the database names: it stays with the gallery
    mark(join(w.gallery, 'sandbox'));
    const db = new DatabaseSync(join(w.data, 'studio.db'));
    db.prepare('INSERT INTO projects VALUES (?, ?)').run('p2', join(w.gallery, 'sandbox'));
    db.close();
    const before = bytesOf(w.gallery);
    const done = await applyOffer(w.install, env, ['data', 'engines', 'models'], w.scripts);
    expect(done.removed.sort()).toEqual(['data', 'engines', 'models']);
    expect(bytesOf(w.gallery)).toEqual(before);
    expect(existsSync(join(w.data, 'studio.db'))).toBe(false);
    expect(existsSync(join(w.data, 'config.json'))).toBe(false);
    expect(done.stayed).toContainEqual({ kind: 'kept', row: 'gallery', folder: w.gallery });
    // the data folder stays as the gallery's way home, and so does the pointer that finds it
    expect(existsSync(join(w.install, 'onart-data.json'))).toBe(true);
  });

  it('a gallery inside the data folder that is no row (unmarked, no frame of the records left) stays whole when the data goes', async () => {
    const w = world('gallery-no-row', false);
    rmSync(join(w.gallery, 'harbour', 'frame.png'));
    rmSync(join(w.gallery, 'harbour', 'frame.json'));
    const before = bytesOf(w.gallery);
    const offer = await offerOf(w.install, env, w.scripts);
    expect(offer?.items.map((item) => item.key)).not.toContain('gallery');
    const done = await applyOffer(w.install, env, ALL, w.scripts);
    expect(done.removed).toContain('data');
    expect(bytesOf(w.gallery)).toEqual(before);
    expect(existsSync(join(w.data, 'studio.db'))).toBe(false);
    expect(done.stayed).toContainEqual({ kind: 'others', row: 'others', folder: w.gallery });
  });

  it('says before anything goes that every ticked folder may stay half removed, so a run cut short leaves the finish page true', async () => {
    const w = world('cut-short');
    const before = tree(w.top);
    let first: { stayed: readonly Stayed[]; tree: string[] } | undefined;
    const offer = await removalOffer(w.install, env, w.scripts);
    removeTicked(offer, ['engines', 'models'], (stayed) => {
      first ??= { stayed, tree: tree(w.top) };
    });
    expect(first?.tree).toEqual(before);
    expect(first?.stayed.filter((one) => one.kind === 'failed').map((one) => one.folder)).toEqual([
      w.home,
      w.models,
    ]);
  });

  it('a ticked gallery inside an unticked data folder goes alone: the data and its pointer stay whole', async () => {
    const w = world('gallery-alone');
    const data = { ...bytesOf(w.data) };
    const done = await applyOffer(w.install, env, ['gallery'], w.scripts);
    expect(done.removed).toEqual(['gallery']);
    expect(existsSync(w.gallery)).toBe(false);
    for (const file of Object.keys(data).filter((name) => !name.includes('projects'))) {
      expect(existsSync(join(w.data, file)), file).toBe(true);
    }
    expect(existsSync(join(w.install, 'onart-data.json'))).toBe(true);
  });

  it('a default uninstall leaves nothing of Onart outside its install folder, the pointer and the folder above the data included', async () => {
    const w = world('default');
    const done = await applyOffer(w.install, env, ALL, w.scripts);
    expect(done.removed.sort()).toEqual(['data', 'engines', 'gallery', 'models']);
    expect(done.stayed).toEqual([]);
    expect(existsSync(w.root)).toBe(false);
    expect(outsideInstall(w)).toEqual([]);
    expect(existsSync(join(w.install, 'onart-data.json'))).toBe(false);
  });

  it('keeps the data folder and its pointer when the data is unticked, and the folder above it too', async () => {
    const w = world('data-kept');
    const done = await applyOffer(w.install, env, ['gallery', 'engines', 'models'], w.scripts);
    expect(done.removed.sort()).toEqual(['engines', 'gallery', 'models']);
    expect(existsSync(join(w.data, 'studio.db'))).toBe(true);
    expect(existsSync(join(w.install, 'onart-data.json'))).toBe(true);
    expect(done.stayed).toContainEqual({ kind: 'kept', row: 'data', folder: w.data });
  });

  it('a data folder without the database stays, with its pointer, and no download of an unmarked folder is offered', async () => {
    const w = world('no-db', false);
    rmSync(join(w.data, 'studio.db'));
    const offer = await offerOf(w.install, env, w.scripts);
    expect(offer?.items.map((item) => item.key)).not.toContain('data');
    expect(offer?.items.map((item) => item.key)).not.toContain('models');
    const before = bytesOf(w.data);
    await applyOffer(w.install, env, ['data', 'models'], w.scripts);
    expect(bytesOf(w.data)).toEqual(before);
    expect(existsSync(join(w.install, 'onart-data.json'))).toBe(true);
  });

  it('an unmarked folder loses only the folders its removed files leave empty: an empty folder of his elsewhere stays', async () => {
    const w = world('prune-up', false);
    for (const his of ['his-empty', join('loras', 'his-sub')]) mkdirSync(join(w.models, his));
    await applyOffer(w.install, env, ['models'], w.scripts);
    expect(existsSync(join(w.models, 'his-empty'))).toBe(true);
    expect(existsSync(join(w.models, 'loras', 'his-sub'))).toBe(true);
    // the folders of the removed downloads, left with nothing, went
    expect(existsSync(join(w.models, 'checkpoints'))).toBe(false);
    expect(existsSync(join(w.models, 'upscale_models'))).toBe(false);
  });

  it('prunes a place that is a drive’s top only along the removed path, up to the first folder that holds anything', () => {
    const w = world('drive-top');
    const way = join(w.top, 'way', 'down');
    mkdirSync(way, { recursive: true });
    mkdirSync(join(w.top, 'his-empty'));
    pruneUp(join(way, 'gone.bin'), parse(w.top).root);
    expect(existsSync(join(w.top, 'way'))).toBe(false);
    expect(existsSync(join(w.top, 'his-empty'))).toBe(true);
    expect(existsSync(w.top)).toBe(true);
  });

  it('takes a project folder Onart made inside an unmarked gallery whole, and nothing of his beside it', async () => {
    const w = world('made-project', false);
    const made = join(w.gallery, 'made');
    mark(made);
    put(join(made, '.onart', 'refs', 'ref.png'));
    const db = new DatabaseSync(join(w.data, 'studio.db'));
    db.prepare('INSERT INTO projects VALUES (?, ?)').run('p2', made);
    db.close();
    const done = await applyOffer(w.install, env, ['gallery'], w.scripts);
    expect(existsSync(made)).toBe(false);
    expect(existsSync(join(w.gallery, 'harbour', 'his-note.txt'))).toBe(true);
    expect(done.stayed).toContainEqual({ kind: 'others', row: 'gallery', folder: w.gallery });
  });

  it('never takes an empty marked folder the database names by a relative path', async () => {
    const w = world('relative-project');
    const target = join(w.top, 'relative');
    mark(target);
    const db = new DatabaseSync(join(w.data, 'studio.db'));
    db.prepare('INSERT INTO projects VALUES (?, ?)').run('p3', relative(process.cwd(), target));
    db.close();
    await applyOffer(w.install, env, ALL, w.scripts);
    expect(existsSync(join(target, MADE_MARKER))).toBe(true);
  });

  it('an unmarked folder loses only recorded files, and what stayed is named', async () => {
    const w = world('unmarked', false);
    const done = await applyOffer(w.install, env, ['gallery', 'engines', 'models'], w.scripts);
    expect(done.removed.sort()).toEqual(['engines', 'gallery', 'models']);
    for (const gone of [
      join(w.gallery, 'harbour', 'frame.png'),
      join(w.gallery, 'harbour', 'frame.json'),
      join(w.home, '.venv'),
      join(w.home, 'install.json'),
      join(w.home, 'custom_nodes', 'onart_ops'),
      join(w.home, 'llama', 'server.exe'),
      w.files.pinned,
      w.files.lora,
      w.files.llm,
      w.files.helper,
    ]) {
      expect(existsSync(gone), gone).toBe(false);
    }
    for (const his of [
      join(w.gallery, 'harbour', 'his-note.txt'),
      join(w.gallery, 'harbour', 'frame.psd'),
      join(w.home, 'notes.txt'),
      join(w.home, 'ComfyUI', 'output', 'his.png'),
      join(w.home, 'ComfyUI', 'changed.py'),
      join(w.home, 'custom_nodes', 'his-pack', 'node.py'),
      join(w.home, 'llama', 'his-extra.txt'),
      w.files.placed,
      w.files.own,
      w.files.changed,
      join(w.data, 'studio.db'),
      join(w.data, 'config.json'),
    ]) {
      expect(existsSync(his), his).toBe(true);
    }
    expect(
      done.stayed
        .filter((one) => one.kind === 'others')
        .map((one) => one.folder)
        .sort(),
    ).toEqual([join(w.gallery), w.home, w.models].sort());
  });

  it('a junction in the models folder keeps the folder it points to, and the folder is a link to nothing of the row’s', async () => {
    const w = world('junction');
    const outside = join(w.top, 'outside');
    const kept = put(join(outside, 'his-model.safetensors'), 'his weights');
    symlinkSync(outside, join(w.models, 'linked'), 'junction');
    const done = await applyOffer(w.install, env, ['models'], w.scripts);
    expect(done.removed).toEqual(['models']);
    expect(existsSync(w.models)).toBe(false);
    expect(readFileSync(kept, 'utf8')).toBe('his weights');
  });

  it('a row whose folder is itself a link is not offered and nothing behind it is touched', async () => {
    const w = world('root-link');
    const behind = join(w.top, 'behind');
    put(join(behind, 'model.safetensors'), 'weights');
    rmSync(w.models, { recursive: true });
    symlinkSync(behind, w.models, 'junction');
    const offer = await offerOf(w.install, env, w.scripts);
    expect(offer?.items.map((item) => item.key)).not.toContain('models');
    await applyOffer(w.install, env, ALL, w.scripts);
    expect(existsSync(join(behind, 'model.safetensors'))).toBe(true);
  });

  it.skipIf(process.platform !== 'win32')(
    'steps past a file that will not go, goes on with the rest and names its folder',
    async () => {
      const w = world('locked');
      // a program that runs in a folder holds it: Windows lets no one remove it
      const locked = join(w.models, 'checkpoints');
      mkdirSync(locked, { recursive: true });
      const holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        cwd: locked,
        stdio: 'ignore',
      });
      await once(holder, 'spawn');
      try {
        const done = await applyOffer(w.install, env, ['models', 'engines'], w.scripts);
        expect(done.stayed).toContainEqual({ kind: 'failed', row: 'models', folder: locked });
        expect(existsSync(join(w.models, 'loras'))).toBe(false);
        expect(existsSync(w.home)).toBe(false);
      } finally {
        holder.kill();
        await once(holder, 'exit');
      }
    },
  );

  it('names the folder above the data when it holds files of his, and leaves it', async () => {
    const w = world('above');
    put(join(w.root, 'his.txt'), 'his');
    const done = await applyOffer(w.install, env, ALL, w.scripts);
    expect(done.stayed).toEqual([{ kind: 'others', row: 'others', folder: w.root }]);
    expect(existsSync(join(w.root, 'his.txt'))).toBe(true);
  });
});

describe('what another copy of Onart still uses', () => {
  /** A second copy that lists its config in the engines' root and names the engine home and the models folder. */
  const withOtherCopy = (w: World, paths: Record<string, string>): void => {
    const otherData = join(w.top, 'dev', 'data');
    put(join(otherData, 'config.json'), JSON.stringify({ paths }));
    put(
      join(w.home, '.onart-engines-root.json'),
      JSON.stringify({ configs: [join(otherData, 'config.json')] }),
    );
  };

  it('is offered with no tick: the engines and the models stay byte for byte when a default uninstall runs', async () => {
    const w = world('shared');
    withOtherCopy(w, { models: w.models });
    const offer = await offerOf(w.install, env, w.scripts);
    const kept = (offer?.items ?? []).filter((item) => item.keptBy !== undefined);
    expect(kept.map((item) => item.key)).toEqual(['engines', 'models']);
    expect(kept.every((item) => item.keptBy === join(w.top, 'dev'))).toBe(true);
    const before = { home: bytesOf(w.home), models: bytesOf(w.models) };
    const done = await applyOffer(w.install, env, ALL, w.scripts);
    expect(done.removed.sort()).toEqual(['data', 'gallery']);
    expect({ home: bytesOf(w.home), models: bytesOf(w.models) }).toEqual(before);
    expect(done.stayed).toContainEqual({ kind: 'kept', row: 'models', folder: w.models });
  });

  it.each([
    ['names the folder', (w: World) => join(w.top, 'dev', 'data'), { models: 'named' }],
    ['uses it as its own models folder', (w: World) => join(w.root, 'dev-data'), {}],
  ])(
    'keeps the models of a copy that shares only the models folder and %s, and offers the engines',
    async (_, dataOf, paths) => {
      const w = world(`models-only-${String(Object.keys(paths).length)}`);
      const config = put(
        join(dataOf(w), 'config.json'),
        JSON.stringify({ paths: 'models' in paths ? { models: w.models } : {} }),
      );
      put(join(w.models, '.onart-models-root.json'), JSON.stringify({ configs: [config] }));
      const offer = await offerOf(w.install, env, w.scripts);
      expect(
        (offer?.items ?? []).filter((item) => item.keptBy !== undefined).map((item) => item.key),
      ).toEqual(['models']);
      const before = bytesOf(w.models);
      await applyOffer(w.install, env, ALL, w.scripts);
      expect(bytesOf(w.models)).toEqual(before);
    },
  );

  it('forgets a copy whose config is gone', async () => {
    const w = world('shared-gone');
    withOtherCopy(w, { models: w.models });
    rmSync(join(w.top, 'dev'), { recursive: true });
    const offer = await offerOf(w.install, env, w.scripts);
    expect(offer?.items.every((item) => item.keptBy === undefined)).toBe(true);
  });
});

describe('the page’s rows and the command line', () => {
  it('writes the rows as UTF-16 with a byte order mark, the fields one to a line, sizes in KB', async () => {
    const w = world('rows');
    const offer = await offerOf(w.install, env, w.scripts);
    const bytes = rowsText(offer?.items ?? []);
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xfe]);
    const lines = bytes.subarray(2).toString('utf16le').split('\r\n');
    expect(lines).toHaveLength((offer?.items.length ?? 0) * ROW_FIELDS + 1);
    expect([lines[0], lines[4]]).toEqual(['program', w.install]); // the key, then the row's folder
    expect(Number(lines[1])).toBeGreaterThan(0); // the size field, in KB
  });

  it('reads the ticked keys back from the file the page writes, one a line', () => {
    const bytes = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('program\r\ngallery\r\n', 'utf16le'),
    ]);
    expect(keysOf(bytes)).toEqual(['program', 'gallery']);
  });

  it('runs as the uninstaller starts it: `list` writes the rows, `apply` of the program alone removes nothing and writes what stays', () => {
    const w = world('cli');
    const script = join(import.meta.dirname, 'uninstall', 'offer.ts');
    const out = join(w.top, 'out', 'rows.txt');
    const keysFile = join(w.top, 'ticked.txt');
    writeFileSync(keysFile, 'program\r\n');
    const result = join(w.top, 'out', 'stayed.txt');
    const before = tree(w.top);
    const run = (...args: string[]): void => {
      execFileSync(process.execPath, [script, ...args], {
        env: { ...process.env, USERPROFILE: env.USERPROFILE },
      });
    };
    run('list', '--install', w.install, '--out', out);
    expect(readFileSync(out).length).toBeGreaterThan(2);
    run('apply', '--install', w.install, '--keys-file', keysFile, '--result', result);
    const records = readFileSync(result).subarray(2).toString('utf16le').split('\r\n');
    expect(records.slice(0, 3)).toEqual(['kept', 'gallery', w.gallery]);
    expect(tree(w.top).filter((file) => !file.includes('out'))).toEqual(
      before.filter((file) => !file.includes('out')),
    );
  });
});

describe('the marker', () => {
  it('is the file name the studio writes into the folders it makes', () => {
    expect(MADE_MARKER).toBe(OWNED_FOLDER_FILE);
  });

  it('is read as a marker only from a file with the time the folder was made', async () => {
    const w = world('marker-text');
    writeFileSync(join(w.models, MADE_MARKER), 'not json');
    const offer = await offerOf(w.install, env, w.scripts);
    expect(offer?.items.find((item) => item.key === 'models')?.unmarked).toBe(true);
  });
});
