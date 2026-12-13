/**
 * The installed Onart the uninstall wizard's tests work on: an install folder, a root with data, an engine home that has run, a
 * llama.cpp build and models, in a scratch folder under the system's temporary folder. Test support only.
 */
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const scratch = mkdtempSync(join(tmpdir(), 'uninstall-offer-'));

/** Removes the scratch folder: every world made by this module's user lies in it. */
export const removeScratch = (): void => {
  rmSync(scratch, { recursive: true, force: true });
};

/** The sha256 of `text`. */
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Writes `text` into `file`, making its folder, and returns the file. */
export const put = (file: string, text = 'x'): string => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
};

/** Every file below `folder`, relative, sorted: a tree to compare before and after. */
export const tree = (folder: string, base = folder): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? tree(join(folder, entry.name), base)
        : [join(folder, entry.name).slice(base.length)],
    )
    .sort();

const COMMIT = 'a'.repeat(40);

/** The app's own files: the pointer to the root, the exe and the engine files the install copies from. */
const putInstall = (install: string, root: string): void => {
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
};

/** The engine home that has run, and a llama.cpp build beside its files, with files of his among them. */
const putEngine = (home: string): void => {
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
  // what an earlier app's install copied and the engine's run wrote: older bytes than the app's resources hold now
  put(join(home, 'custom_nodes', 'onart_ops', '__init__.py'), 'an older pack');
  put(join(home, 'custom_nodes', 'onart_ops', 'degrid.py'), 'an older module');
  put(join(home, 'custom_nodes', 'onart_ops', '__pycache__', 'degrid.cpython-312.pyc'));
  put(join(home, 'requirements.in'), 'older requirements');
  put(join(home, 'requirements.lock'), 'older lock');
  put(join(home, 'torch-overrides', 'cu126.txt'), 'older overrides');
  put(
    join(home, 'llama', '.onart-llama.json'),
    JSON.stringify({ build: 9, files: ['server.exe'] }),
  );
  put(join(home, 'llama', 'server.exe'), 'server');
  put(join(home, 'llama', 'his-extra.txt'), 'his file in the build folder');
};

/** The marker Onart writes into a folder it made. */
const MARKER = '.onart-made.json';

/** Writes the marker into `folder`, as `ownedFolder` does when it makes one. */
export const mark = (folder: string): void => {
  put(join(folder, MARKER), JSON.stringify({ made: '2026-01-01T00:00:00.000Z' }));
};

/** The data folder: config, caches, a project with a frame and a note of his, and a backup. */
const putData = (data: string): void => {
  put(join(data, 'config.json'), JSON.stringify({ paths: {} }));
  put(join(data, 'cache', 'thumbs', 't.webp'));
  put(join(data, 'logs', 'a.log'));
  put(join(data, 'projects', 'harbour', 'frame.png'), 'frame');
  put(join(data, 'projects', 'harbour', 'frame.json'), '{}');
  put(join(data, 'projects', 'harbour', 'his-note.txt'), 'his note');
  // his own edit of the frame, saved beside it under the frame's name: no frame's record names it
  put(join(data, 'projects', 'harbour', 'frame.psd'), 'his edit');
  put(join(data, 'backups', 'studio.db.bak'), 'backup');
};

/** A frame's stored body as the studio keeps it: the paths of its picture and sidecar in the project folder `folder`. */
const frameBody = (folder: string): string =>
  JSON.stringify({
    files: {
      image: { win: join(folder, 'frame.png'), wsl: '/frame.png' },
      sidecar: { win: join(folder, 'frame.json'), wsl: '/frame.json' },
    },
  });

/**
 * The models: an image model the studio downloaded, a copy of its bytes he placed himself, a downloaded LoRA, a language model of his
 * own, a LoRA of his own; their records.
 */
const putModels = (models: string, data: string) => {
  const files = {
    checkpoint: put(join(models, 'checkpoints', 'qwen.safetensors'), 'qwen-weights'),
    copied: put(join(models, 'checkpoints', 'qwen-copy.safetensors'), 'qwen-weights'),
    lora: put(join(models, 'loras', 'downloaded.safetensors'), 'lora-weights'),
    llm: put(join(models, 'llm', 'assistant.gguf'), 'llm-weights'),
    helper: put(join(models, 'upscale_models', 'up.pth'), 'helper-weights'),
    placed: put(join(models, 'loras', 'mine.safetensors'), 'his-lora'),
    own: put(join(models, 'llm', 'own.gguf'), 'his-llm'),
    changed: put(join(models, 'loras', 'moved.safetensors'), 'before'),
  };
  const records: Record<string, { sizeBytes: number; mtimeMs: number; sha256: string }> = {};
  for (const [key, text] of Object.entries({
    checkpoint: 'qwen-weights',
    copied: 'qwen-weights',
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
  const db = new DatabaseSync(join(data, 'studio.db'));
  db.exec(`
    CREATE TABLE projects (id TEXT, output_root TEXT);
    CREATE TABLE frames (project_id TEXT, base_name TEXT, data TEXT);
    CREATE TABLE lora_origins (sha256 TEXT);
    CREATE TABLE llm_origins (sha256 TEXT);
    CREATE TABLE helper_origins (sha256 TEXT, source TEXT);
    CREATE TABLE model_origins (sha256 TEXT, path TEXT, bytes INTEGER);
    INSERT INTO model_origins VALUES ('${sha('qwen-weights')}', 'checkpoints/qwen.safetensors', 12);
    INSERT INTO projects VALUES ('p1', '${join(data, 'projects', 'harbour').replaceAll("'", "''")}');
    INSERT INTO frames VALUES ('p1', 'frame', '${frameBody(join(data, 'projects', 'harbour')).replaceAll("'", "''")}');
    INSERT INTO lora_origins VALUES ('${sha('lora-weights')}'), ('${sha('lora-weights2')}');
    INSERT INTO llm_origins VALUES ('${sha('llm-weights')}');
    INSERT INTO helper_origins VALUES ('${sha('helper-weights')}', 'seed'), ('${sha('his-lora')}', 'local');
  `);
  db.close();
  return files;
};

/**
 * One installed Onart in a fresh folder: the app, a root with data, engine and models, and what lies in them. The gallery, the
 * engines' folder and the models folder hold the marker as Onart's own making leaves it, unless `marked` is false (an install an
 * earlier build made).
 */
export const world = (name: string, marked = true) => {
  const top = join(scratch, name);
  const install = join(top, 'install');
  const root = join(top, 'root');
  const data = join(root, 'data');
  const home = join(root, 'engine');
  const models = join(root, 'models');
  const gallery = join(data, 'projects');
  putInstall(install, root);
  putEngine(home);
  putData(data);
  const files = putModels(models, data);
  if (marked) for (const folder of [gallery, home, models]) mark(folder);
  return { top, install, root, data, home, models, gallery, files };
};

/** The world's folders and files with their bytes: a picture of what lies there, to hold against what is left. */
export const bytesOf = (folder: string): Record<string, string> =>
  Object.fromEntries(
    tree(folder).map((file) => [file, readFileSync(join(folder, file)).toString('base64')]),
  );

/** The environment the offer script reads: a user folder that holds no Onart root. */
export const env = { USERPROFILE: join(scratch, 'nobody') };
