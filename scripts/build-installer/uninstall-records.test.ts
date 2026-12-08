import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  INSTALL_FOLDERS_FILE as CONTRACT_HANDOFF,
  PROGRAM_FOLDER as CONTRACT_PROGRAM_FOLDER,
} from '../../packages/contracts/src/install-folders.ts';

import { ONART_FOLDER_MARKS } from './guards.ts';
import { env, put, removeScratch } from './uninstall-world.ts';
import {
  INSTALL_FOLDERS_FILE,
  PROGRAM_FOLDER,
  STUDIO_DATABASE,
  placesOf,
} from './uninstall/records.ts';

afterAll(removeScratch);

describe('the places of a program installed in an Onart folder', () => {
  it('finds the data beside it with no pointer, and the engines and models where its config names them', () => {
    expect(PROGRAM_FOLDER).toBe(CONTRACT_PROGRAM_FOLDER);
    const top = mkdtempSync(join(tmpdir(), 'uninstall-onart-'));
    try {
      const onart = join(top, 'My Onart');
      const heavy = join(top, 'heavy');
      const install = join(onart, 'App');
      put(join(install, 'Onart.exe'));
      const engine = join(heavy, 'engines', 'comfy');
      const models = join(heavy, 'models');
      put(join(onart, 'data', 'config.json'), JSON.stringify({ paths: { engine, models } }));
      expect(placesOf(install, env)).toMatchObject({
        dataDir: join(onart, 'data'),
        engineHome: engine,
        enginesDir: join(heavy, 'engines'),
        modelsRoot: models,
      });
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  });

  it('finds the old default’s data an update kept, unless the Onart folder holds the studio or a fresh install’s handoff', () => {
    expect(INSTALL_FOLDERS_FILE).toBe(CONTRACT_HANDOFF);
    expect(ONART_FOLDER_MARKS).toContain(`data\\${STUDIO_DATABASE}`);
    const top = mkdtempSync(join(tmpdir(), 'uninstall-onart-'));
    try {
      const home = { USERPROFILE: join(top, 'home') };
      const old = join(top, 'home', 'Onart', 'data');
      const install = join(top, 'D', 'Onart', 'app');
      const own = join(top, 'D', 'Onart', 'data');
      put(join(install, 'Onart.exe'));
      put(join(old, STUDIO_DATABASE));
      expect(placesOf(install, home)?.dataDir).toBe(old);
      put(join(install, 'resources', INSTALL_FOLDERS_FILE), '{}');
      put(join(own, 'config.json'), '{}');
      expect(placesOf(install, home)?.dataDir).toBe(own);
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  });
});
