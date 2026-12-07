import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { ANONYMOUS_FOLDER, makeOutputRootJudge } from '@onart/core';

import { engineFolderShownOf } from './engine-home.ts';
import { comfyDesktopFolders, modelRoots } from './model-roots.ts';
import { galleryTrashFolder } from './trash.ts';

import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { OutputRootJudge, OutputRootPolicy } from '@onart/core';
import type { PathRefusalWhat } from '@onart/contracts';

/** The studio's own folders inside the data dir: no project may keep frames there. */
export const SERVICE_DIRS = [
  'engine',
  'logs',
  'run',
  'cache',
  'backups',
  ANONYMOUS_FOLDER,
] as const;

/** A folder and, when it is a link (the Desktop models are), the folder it points to. */
export const withTarget = (path: string): string[] => {
  if (!existsSync(path)) {
    return [path];
  }
  const target = realpathSync(path);
  return target === path ? [path] : [path, target];
};

/** A folder an output root may not lie in, with what it is in the refusal's words. */
export interface ForbiddenPath {
  readonly path: string;
  readonly what: string;
  /** The typed `what` of a refusal (`details.what`). */
  readonly kind?: PathRefusalWhat;
}

/**
 * Every model folder (and the target of a link), as a forbidden path: Comfy Desktop's two are
 * `desktop-models` (never written), the studio's own `models`.
 */
export const modelFolders = (config: StudioConfig): ForbiddenPath[] => {
  const desktop = new Set(
    comfyDesktopFolders()
      .flatMap(withTarget)
      .map((path) => path.toLowerCase()),
  );
  // Desktop's folders are forbidden though the studio reads none of them
  return [...new Set([...comfyDesktopFolders(), ...modelRoots(config)])]
    .flatMap(withTarget)
    .map((path) =>
      desktop.has(path.toLowerCase())
        ? { path, what: 'a model folder', kind: 'desktop-models' as const }
        : { path, what: 'a model folder', kind: 'models' as const },
    );
};

/** What `buildOutputRootPolicy` may be asked besides the config. */
export interface OutputRootOptions {
  /** More forbidden folders, e.g. the engine home the studio started with. */
  readonly also?: readonly ForbiddenPath[];
  /** What is judged, in the refusal's words; the output root when absent (a project's). */
  readonly subject?: string;
}

/**
 * The output-root policy of this studio: not in the two ComfyUI model folders
 * (nor where their links point, nor `paths.models` of the config), not under the
 * layout's engines folder (`<repo>/engines`, or `<install>\engine` when packaged) nor in the
 * engines' root (the parent of the engine home `paths.engine`, else the home), not in the data dir's service folders, not on the guarded drive
 * (`config.guardedDrive`: the system drive in the repo's studio). It reads the config it is given: build it again after the config changed. The judge
 * adds the typed reason of a refusal; the policy is its English line alone.
 */
export const buildOutputRootJudge = (
  config: StudioConfig,
  layout: RuntimeLayout,
  { also = [], subject }: OutputRootOptions = {},
): OutputRootJudge =>
  makeOutputRootJudge({
    drives: config.guardedDrive === undefined ? [] : [config.guardedDrive],
    ...(subject === undefined ? {} : { subject }),
    folders: [
      ...modelFolders(config),
      {
        path: layout.enginesDir(config.dataDir, config.paths.engine),
        what: "the engine's folder",
        kind: 'engine' as const,
      },
      {
        path: engineFolderShownOf(config, layout),
        what: "the engine's folder",
        kind: 'engine' as const,
      },
      ...also,
      ...SERVICE_DIRS.map((name) => ({
        path: join(config.dataDir, name),
        what: 'a studio service folder',
        kind: 'service' as const,
      })),
      // the shared trash: no project may keep its frames there
      {
        path: galleryTrashFolder(config),
        what: 'the studio trash',
        kind: 'service' as const,
      },
    ],
  });

/** {@link buildOutputRootJudge} reduced to the English line: what `projects.add` throws. */
export const buildOutputRootPolicy = (
  config: StudioConfig,
  layout: RuntimeLayout,
  options: OutputRootOptions = {},
): OutputRootPolicy => {
  const judge = buildOutputRootJudge(config, layout, options);
  return (root) => judge(root)?.message;
};
