/**
 * A test's scratch folder for a world: a data dir path (made by the world), a stub SPA build with an `index.html`, an
 * instance folder, all under one temp folder (the run's `TEMP`). `remove` deletes the whole folder.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The folders of one test's world. */
export interface Scratch {
  readonly base: string;
  readonly dataDir: string;
  readonly webDist: string;
  readonly instanceDir: string;
  remove(): void;
}

/** Makes the scratch folders; the data dir is left for the world to create. */
export const makeScratch = (): Scratch => {
  const base = mkdtempSync(join(tmpdir(), 'world-'));
  const webDist = join(base, 'web');
  mkdirSync(webDist, { recursive: true });
  // a whole build for the pin: the stamp and a closed document
  writeFileSync(
    join(webDist, 'index.html'),
    '<!doctype html><title>world-web</title>world-web</html>',
  );
  writeFileSync(join(webDist, 'build.json'), JSON.stringify({ stamp: 'world' }));
  return {
    base,
    dataDir: join(base, 'data'),
    webDist,
    instanceDir: join(base, 'instance'),
    remove: () => {
      rmSync(base, { recursive: true, force: true, maxRetries: 5 });
    },
  };
};
