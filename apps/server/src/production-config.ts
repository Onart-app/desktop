import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { GALLERY_FOLDER } from '@onart/core';

import { parseServerArgs } from './args.ts';
import { loadConfig, writeConfigFile } from './config.ts';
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

/**
 * The config of the user's studio (`main.ts`): the command line and `config.json` as {@link loadConfig} reads them, plus
 * the layout's real models home. Anything else (a test, a world, an agent's studio) loads the config without it, so
 * it keeps its models in its own data dir. A studio of the user's that finds no `config.json` writes {@link FRESH_INSTALL_CONFIG}
 * first, with `paths.gallery` set to `<root>\projects` for an installed app's root layout (one on a pinned port is a test's or an
 * agent's and starts bare).
 */
export const loadProductionConfig = async (
  argv: readonly string[],
  layout: RuntimeLayout,
): Promise<StudioConfig> => {
  const overrides = parseServerArgs(argv);
  const dataDir = layout.resolveDataDir(overrides.dataDir);
  const file = join(dataDir, 'config.json');
  if (overrides.port === undefined && !existsSync(file)) {
    const gallery = rootGallery(layout, dataDir);
    await writeConfigFile(
      file,
      gallery === undefined
        ? FRESH_INSTALL_CONFIG
        : { ...FRESH_INSTALL_CONFIG, paths: { gallery } },
    );
  }
  return loadConfig({ ...overrides, modelsHome: layout.modelsHome(dataDir) }, layout);
};
