import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { ROW_FIELDS, applyOffer, keysOf, offerOf, rowsText } from './uninstall/offer.ts';

const scratch = mkdtempSync(join(tmpdir(), 'uninstall-offer-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const put = (file: string, text = 'x'): string => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
};

/** Every file below `folder`, relative, sorted: a tree to compare before and after. */
const tree = (folder: string, base = folder): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? tree(join(folder, entry.name), base)
        : [join(folder, entry.name).slice(base.length)],
    )
    .sort();

const COMMIT = 'a'.repeat(40);

/** One installed Onart in a fresh folder: the app, a root with data, engine and models, and what lies in them. */
const world = (name: string) => {
  const top = join(scratch, name);
  const install = join(top, 'install');
  const root = join(top, 'root');
  const data = join(root, 'data');
  const home = join(root, 'engine');
  const models = join(root, 'models');
  const scripts = join(top, 'scripts');
  put(join(install, 'onart-data.json'), JSON.stringify({ root }));
  put(join(install, 'Onart.exe'));
  put(join(install, 'resources', 'engine', 'launch.py'), 'launcher');
  put(
    join(install, 'resources', 'engine', 'files', `${COMMIT.slice(0, 12)}.json`),
    JSON.stringify({
      commit: COMMIT,
      files: [
        { path: 'main.py', size: 4, sha256: sha('main') },
        { path: 'changed.py', size: 3, sha256: sha('old') },
      ],
    }),
  );
  // the engine
  put(
    join(home, 'install.json'),
    JSON.stringify({
      comfyui: { tag: 'v1', commit: COMMIT },
      paths: { home, python: 'p', launch: 'l', comfyDir: 'c', modelPaths: 'm' },
      files: ['launch.py', '.venv/Scripts/python.exe'],
      packs: [{ name: 'pack-one', commit: COMMIT }],
    }),
  );
  put(join(home, 'launch.py'), 'launcher');
  put(join(home, '.venv', 'Scripts', 'python.exe'), 'python-binary');
  put(join(home, 'python', 'lib.py'));
  put(join(home, 'ComfyUI', 'main.py'), 'main');
  put(join(home, 'ComfyUI', 'changed.py'), 'edited by him');
  put(join(home, 'ComfyUI', 'output', 'his.png'), 'his picture');
  put(join(home, 'ComfyUI', 'comfy', '__pycache__', 'a.pyc'));
  put(join(home, 'custom_nodes', 'pack-one', 'node.py'));
  put(join(home, 'custom_nodes', 'his-pack', 'node.py'), 'his node');
  put(join(home, 'notes.txt'), 'his notes');
  put(
    join(home, 'llama', '.onart-llama.json'),
    JSON.stringify({ build: 9, files: ['server.exe'] }),
  );
  put(join(home, 'llama', 'server.exe'), 'server');
  put(join(home, 'llama', 'his-extra.txt'), 'his file in the build folder');
  // the data
  put(join(data, 'config.json'), JSON.stringify({ paths: {} }));
  put(join(data, 'cache', 'thumbs', 't.webp'));
  put(join(data, 'logs', 'a.log'));
  put(join(data, 'projects', 'harbour', 'frame.png'), 'frame');
  put(join(data, 'backups', 'studio.db.bak'), 'backup');
  // the models: a catalog image model, a downloaded LoRA, a language model of his own, a LoRA of his own
  const files = {
    pinned: put(join(models, 'checkpoints', 'qwen.safetensors'), 'qwen-weights'),
    lora: put(join(models, 'loras', 'downloaded.safetensors'), 'lora-weights'),
    llm: put(join(models, 'llm', 'assistant.gguf'), 'llm-weights'),
    helper: put(join(models, 'upscale_models', 'up.pth'), 'helper-weights'),
    placed: put(join(models, 'loras', 'mine.safetensors'), 'his-lora'),
    own: put(join(models, 'llm', 'own.gguf'), 'his-llm'),
    changed: put(join(models, 'loras', 'moved.safetensors'), 'before'),
  };
  const records: Record<string, { sizeBytes: number; mtimeMs: number; sha256: string }> = {};
  for (const [key, text] of Object.entries({
    pinned: 'qwen-weights',
    lora: 'lora-weights',
    llm: 'llm-weights',
    helper: 'helper-weights',
    placed: 'his-lora',
    own: 'his-llm',
  })) {
    const file = files[key as keyof typeof files];
    const facts = statSync(file);
    records[file.toLowerCase()] = {
      sizeBytes: facts.size,
      mtimeMs: facts.mtimeMs,
      sha256: sha(text),
    };
  }
  records[files.changed.toLowerCase()] = { sizeBytes: 1, mtimeMs: 1, sha256: sha('lora-weights2') };
  put(join(data, 'cache', 'models.json'), JSON.stringify({ version: 1, files: records }));
  put(join(scripts, 'pinned-sha256.json'), JSON.stringify([sha('qwen-weights')]));
  const db = new DatabaseSync(join(data, 'studio.db'));
  db.exec(`
    CREATE TABLE projects (output_root TEXT);
    CREATE TABLE lora_origins (sha256 TEXT);
    CREATE TABLE llm_origins (sha256 TEXT);
    CREATE TABLE helper_origins (sha256 TEXT, source TEXT);
    INSERT INTO projects VALUES ('${join(data, 'projects', 'harbour').replaceAll("'", "''")}');
    INSERT INTO lora_origins VALUES ('${sha('lora-weights')}'), ('${sha('lora-weights2')}');
    INSERT INTO llm_origins VALUES ('${sha('llm-weights')}');
    INSERT INTO helper_origins VALUES ('${sha('helper-weights')}', 'seed'), ('${sha('his-lora')}', 'local');
  `);
  db.close();
  return { top, install, root, data, home, models, scripts, files };
};

const env = { USERPROFILE: join(scratch, 'nobody') };
const offeredKeys = async (w: ReturnType<typeof world>): Promise<string[]> =>
  ((await offerOf(w.install, env, w.scripts))?.items ?? []).map((item) => item.key).sort();

describe('what the uninstaller offers: only what a record of Onart’s says it brought', () => {
  it('offers the engine, the llama.cpp build, the downloaded models by kind and the caches, and nothing of his', async () => {
    const w = world('offer');
    const offer = await offerOf(w.install, env, w.scripts);
    const byId = new Map(offer?.items.map((item) => [item.id, item]));
    expect([...byId.keys()].sort()).toEqual(
      [
        'cache',
        'engineComfy',
        'engineLlama',
        'modelDiffusion',
        'modelHelper',
        'modelLlm',
        'modelLora',
      ].sort(),
    );
    const everything = (offer?.items ?? []).flatMap((item) => item.paths);
    for (const his of [
      join(w.home, 'notes.txt'),
      join(w.home, 'ComfyUI', 'output', 'his.png'),
      join(w.home, 'ComfyUI', 'changed.py'),
      join(w.home, 'custom_nodes', 'his-pack'),
      join(w.home, 'llama', 'his-extra.txt'),
      w.files.placed,
      w.files.own,
      w.files.changed,
      join(w.data, 'projects'),
      join(w.data, 'backups'),
      join(w.data, 'studio.db'),
      join(w.data, 'config.json'),
    ]) {
      expect(everything.filter((path) => path.toLowerCase().startsWith(his.toLowerCase()))).toEqual(
        [],
      );
    }
    expect(byId.get('modelLora')?.paths).toEqual([w.files.lora]);
    expect(byId.get('modelDiffusion')?.paths).toEqual([w.files.pinned]);
    expect(byId.get('engineComfy')?.bytes).toBeGreaterThan(0);
  });

  it('offers no model while the database cannot be read: a file proves nothing alone', async () => {
    const w = world('nodb');
    rmSync(join(w.data, 'studio.db'));
    expect((await offeredKeys(w)).some((key) => key.startsWith('model:'))).toBe(false);
  });

  it('offers nothing without a data folder', async () => {
    const w = world('nodata');
    rmSync(w.data, { recursive: true });
    expect(await offerOf(w.install, env, w.scripts)).toBeUndefined();
  });
});

describe('what a tick removes', () => {
  it('removes nothing when nothing is ticked, or when the key is no offered row', async () => {
    const w = world('none');
    const before = tree(w.top);
    expect(await applyOffer(w.install, env, [], w.scripts)).toEqual([]);
    expect(
      await applyOffer(
        w.install,
        env,
        [w.models, join(w.data, 'projects'), '..', 'engine'],
        w.scripts,
      ),
    ).toEqual([]);
    expect(tree(w.top)).toEqual(before);
  });

  it('removes a ticked item whole and leaves the unticked ones and every file of his', async () => {
    const w = world('tick');
    const removed = await applyOffer(
      w.install,
      env,
      ['engine:' + w.home.toLowerCase(), 'model:modelLora', 'cache'],
      w.scripts,
    );
    expect(removed.sort()).toEqual(['cache', 'engine:' + w.home.toLowerCase(), 'model:modelLora']);
    // ticked: gone
    for (const gone of [
      join(w.home, '.venv'),
      join(w.home, 'python'),
      join(w.home, 'install.json'),
      join(w.home, 'launch.py'),
      join(w.home, 'ComfyUI', 'main.py'),
      join(w.home, 'ComfyUI', 'comfy'),
      join(w.home, 'custom_nodes', 'pack-one'),
      w.files.lora,
      join(w.data, 'cache'),
      join(w.data, 'logs'),
    ]) {
      expect(existsSync(gone), gone).toBe(false);
    }
    // not ticked, or never offered: still there
    for (const kept of [
      w.files.pinned,
      w.files.llm,
      w.files.helper,
      w.files.placed,
      w.files.own,
      w.files.changed,
      join(w.home, 'notes.txt'),
      join(w.home, 'ComfyUI', 'output', 'his.png'),
      join(w.home, 'ComfyUI', 'changed.py'),
      join(w.home, 'custom_nodes', 'his-pack', 'node.py'),
      join(w.home, 'llama', 'server.exe'),
      join(w.data, 'projects', 'harbour', 'frame.png'),
      join(w.data, 'backups', 'studio.db.bak'),
      join(w.data, 'config.json'),
      join(w.data, 'studio.db'),
      join(w.install, 'Onart.exe'),
    ]) {
      expect(existsSync(kept), kept).toBe(true);
    }
  });

  it('takes the files a llama.cpp marker lists and leaves the one he put in the folder', async () => {
    const w = world('llama');
    await applyOffer(w.install, env, ['engine:llama'], w.scripts);
    expect(existsSync(join(w.home, 'llama', 'server.exe'))).toBe(false);
    expect(existsSync(join(w.home, 'llama', 'his-extra.txt'))).toBe(true);
  });

  it('never takes a file under a project folder, nor the gallery, even when a record points there', async () => {
    const w = world('gallery');
    const inGallery = put(join(w.data, 'projects', 'harbour', 'kept.safetensors'), 'lora-weights');
    // the project lies inside the models folder, and the file is a recorded LoRA there
    const db = new DatabaseSync(join(w.data, 'studio.db'));
    db.exec(`INSERT INTO projects VALUES ('${join(w.models, 'loras').replaceAll("'", "''")}')`);
    db.close();
    await applyOffer(w.install, env, ['model:modelLora', 'cache'], w.scripts);
    expect(existsSync(inGallery)).toBe(true);
    expect(existsSync(w.files.lora)).toBe(true); // it lies in a project's folder
  });
});

describe('what another copy of Onart still uses', () => {
  /** A second copy that lists its config in the engines' root and names the engine home and the models folder. */
  const withOtherCopy = (w: ReturnType<typeof world>, paths: Record<string, string>): void => {
    const otherData = join(w.top, 'dev', 'data');
    put(join(otherData, 'config.json'), JSON.stringify({ paths }));
    put(
      join(w.home, '.onart-engines-root.json'),
      JSON.stringify({ configs: [join(otherData, 'config.json')] }),
    );
  };

  it('is offered without a tick path: the llama.cpp builds and the models folder it names stay, and apply refuses them', async () => {
    const w = world('shared');
    withOtherCopy(w, { models: w.models });
    const offer = await offerOf(w.install, env, w.scripts);
    const kept = (offer?.items ?? []).filter((item) => item.keptBy !== undefined);
    expect(kept.map((item) => item.id).sort()).toEqual(
      ['engineLlama', 'modelDiffusion', 'modelHelper', 'modelLlm', 'modelLora'].sort(),
    );
    expect(kept.every((item) => item.keptBy === join(w.top, 'dev'))).toBe(true);
    const before = tree(w.top);
    expect(
      await applyOffer(
        w.install,
        env,
        kept.map((item) => item.key),
        w.scripts,
      ),
    ).toEqual([]);
    expect(tree(w.top)).toEqual(before);
  });

  it('keeps the engine home the other copy names, and offers the rest', async () => {
    const w = world('shared-home');
    withOtherCopy(w, { engine: w.home });
    const offer = await offerOf(w.install, env, w.scripts);
    const comfy = offer?.items.find((item) => item.id === 'engineComfy');
    expect(comfy?.keptBy).toBe(join(w.top, 'dev'));
    expect(offer?.items.find((item) => item.id === 'modelLora')?.keptBy).toBeUndefined();
  });

  it.each([
    [
      'names the folder',
      (w: ReturnType<typeof world>) => join(w.top, 'dev', 'data'),
      { models: 'named' },
    ],
    [
      'uses it as its own models folder',
      (w: ReturnType<typeof world>) => join(w.root, 'dev-data'),
      {},
    ],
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
      const kept = (offer?.items ?? []).filter((item) => item.keptBy !== undefined);
      expect(kept.map((item) => item.id).sort()).toEqual(
        ['modelDiffusion', 'modelHelper', 'modelLlm', 'modelLora'].sort(),
      );
      const before = tree(w.top);
      expect(
        await applyOffer(
          w.install,
          env,
          kept.map((item) => item.key),
          w.scripts,
        ),
      ).toEqual([]);
      expect(tree(w.top)).toEqual(before);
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
  it('writes the rows as UTF-16 with a byte order mark, one tab-separated line each, sizes in KB', async () => {
    const w = world('rows');
    const offer = await offerOf(w.install, env, w.scripts);
    const bytes = rowsText(offer?.items ?? []);
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xfe]);
    const lines = bytes.subarray(2).toString('utf16le').split('\r\n');
    expect(lines).toHaveLength((offer?.items.length ?? 0) * ROW_FIELDS + 1);
    expect(Number(lines[3])).toBeGreaterThan(0); // the size field, in KB
  });

  it('reads the ticked keys back from the file the page writes, one a line', () => {
    const bytes = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('cache\r\nmodel:modelLora\r\n', 'utf16le'),
    ]);
    expect(keysOf(bytes)).toEqual(['cache', 'model:modelLora']);
  });

  it('runs as the uninstaller starts it: `list` writes the rows, `apply` with no key removes nothing', () => {
    const w = world('cli');
    const script = join(import.meta.dirname, 'uninstall', 'offer.ts');
    const out = join(w.top, 'out', 'rows.txt');
    const keysFile = put(join(w.top, 'ticked.txt'), '');
    const before = tree(w.top);
    execFileSync(process.execPath, [script, 'list', '--install', w.install, '--out', out], {
      env: { ...process.env, USERPROFILE: env.USERPROFILE },
    });
    expect(readFileSync(out).length).toBeGreaterThan(2);
    execFileSync(
      process.execPath,
      [script, 'apply', '--install', w.install, '--keys-file', keysFile],
      {
        env: { ...process.env, USERPROFILE: env.USERPROFILE },
      },
    );
    expect(tree(w.top).filter((file) => !file.includes('out'))).toEqual(
      before.filter((file) => !file.includes('out')),
    );
  });
});
