import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { INSTALL_FOLDERS_FILE, InstallFoldersSchema } from '@onart/contracts';
import { GALLERY_FOLDER } from '@onart/core';

import { parseServerArgs } from './args.ts';
import { loadConfig, writeConfigFile } from './config.ts';
import { ENGINES_FOLDER } from './engine-home.ts';
import { within } from './paths-policy.ts';
import { installFolderOf, rootOfDataDir } from './runtime-layout.ts';

import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';

/**
 * What a fresh install of the user's studio starts with: every model part loads by itself when a job needs it
 * («Автоматично»). The config reads an absent switch as off, so this is written once, when there is no `config.json` yet; a
 * file that exists (even one with the switches off) is the user's and is never touched.
 */
const FRESH_INSTALL_CONFIG = {
  memory: { autoLoad: { diffusion: true, llm: true, aux: true } },
} as const;

/** The name ComfyUI's home takes in an engines root where nothing is installed yet. */
const FRESH_ENGINE_HOME = 'comfy';

/** The models folder's name in the folder for engines and models. */
const MODELS_FOLDER = 'models';

/**
 * The gallery a fresh install of an installed app starts with: `<root>\projects` when the data folder is `<root>\data` and the
 * root is not the install folder (an earlier build's `<install>\data` keeps its gallery in the data folder); undefined otherwise.
 */
const rootGallery = (layout: RuntimeLayout, dataDir: string): string | undefined => {
  const root = layout.mode === 'packaged' ? rootOfDataDir(dataDir) : undefined;
  return root === undefined || within(root, installFolderOf(layout))
    ? undefined
    : join(root, GALLERY_FOLDER);
};

/** The byte order mark (U+FEFF) a hand-saved file may start with; JSON.parse refuses it. */
const BOM = String.fromCharCode(0xfeff);

/** The parsed JSON of `text`, or undefined when it is none. */
const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text.startsWith(BOM) ? text.slice(1) : text) as unknown;
  } catch {
    return undefined; // a handoff that will not parse hands nothing: the layout's own folders stand
  }
};

/**
 * The engine and models folders the installer handed to an installed app's first start (`<resources>\install-folders.json`): the
 * engine home `<heavy>\engines\comfy` and `<heavy>\models`, when the handoff is well formed and names the Onart folder whose data
 * folder this is. The file is read once: it is deleted whatever it holds. Undefined without one (a dev run, an update, an old
 * install, a later start).
 */
const handedFolders = async (
  layout: RuntimeLayout,
  dataDir: string,
): Promise<{ engine: string; models: string } | undefined> => {
  if (layout.mode !== 'packaged') return undefined;
  const file = join(layout.root, INSTALL_FOLDERS_FILE);
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return undefined; // no handoff: nothing was handed, the layout's own folders stand
  }
  await rm(file, { force: true });
  const handed = InstallFoldersSchema.safeParse(jsonOf(text));
  const root = rootOfDataDir(dataDir);
  if (!handed.success || root === undefined) return undefined;
  if (resolve(root).toLowerCase() !== resolve(handed.data.onart).toLowerCase()) return undefined;
  return {
    engine: join(handed.data.heavy, ENGINES_FOLDER, FRESH_ENGINE_HOME),
    models: join(handed.data.heavy, MODELS_FOLDER),
  };
};

/**
 * The config of the user's studio (`main.ts`): the command line and `config.json` as {@link loadConfig} reads them, plus
 * the layout's real models home. Anything else (a test, a world, an agent's studio) loads the config without it, so
 * it keeps its models in its own data dir. A studio of the user's that finds no `config.json` writes {@link FRESH_INSTALL_CONFIG}
 * first, with `paths.gallery` set to `<root>\projects` for an installed app's root layout and `paths.engine`, `paths.models`
 * under the folder for engines and models the installer handed over (one on a pinned port is a test's or an agent's and starts bare).
 */
export const loadProductionConfig = async (
  argv: readonly string[],
  layout: RuntimeLayout,
): Promise<StudioConfig> => {
  const overrides = parseServerArgs(argv);
  const dataDir = layout.resolveDataDir(overrides.dataDir);
  const file = join(dataDir, 'config.json');
  if (overrides.port === undefined) {
    const handed = await handedFolders(layout, dataDir);
    if (!existsSync(file)) {
      const gallery = rootGallery(layout, dataDir);
      const paths = { ...(gallery === undefined ? {} : { gallery }), ...handed };
      await writeConfigFile(
        file,
        Object.keys(paths).length === 0 ? FRESH_INSTALL_CONFIG : { ...FRESH_INSTALL_CONFIG, paths },
      );
    }
  }
  return loadConfig({ ...overrides, modelsHome: layout.modelsHome(dataDir) }, layout);
};
