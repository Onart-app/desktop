/**
 * How long a folder for an engine may be: the deepest path an engine install writes below its home, from the file lists the app
 * ships (ComfyUI's and the node packs', the wheel lists, the Python archive) under the engine's layout. The installer's folder page
 * (`scripts/build-installer`, the folder for engines and models) and the install's preflight (the engine home) read the same
 * figures from here, so a folder one refuses is a folder the other refuses.
 */
import { join } from 'node:path';

import { engineLayout } from './layout.ts';
import { readEnginePins, readFileList, sourcesOf } from './engine-pins.ts';
import { TORCH_BUILDS } from './pins.ts';
import {
  PYTHON_ARCHIVE_FILE,
  readPythonArchive,
  readWheelList,
  wheelListFile,
} from './wheel-list.ts';

import type { EnginePins, FileList } from './engine-pins.ts';
import type { PythonArchive } from './wheel-list.ts';

/**
 * The longest path Windows opens without the long-path prefix, which the installer's file writes and the engine's Python tools do
 * not use: `MAX_PATH` (260) less its closing NUL.
 */
export const WINDOWS_PATH_LIMIT = 259;

/**
 * The deepest path below `Lib\site-packages` of an installed venv, in characters with the backslash that opens it. A wheel list
 * names the wheels, not what each wheel unpacks to, so this is measured on an install (torch's headers,
 * `torch\include\ATen\native\transformers\cuda\mem_eff_attention\iterators\…`: 119) with room for a newer wheel and for the Python
 * archive's own packages, whose deepest path is two characters shorter.
 */
export const SITE_PACKAGES_DEEPEST = 128;

/** The longest number a build folder takes after its name when the plain name is in use (`-99`): {@link asideHomeOf}'s counter. */
const BUILD_NUMBER = '-99';

/** What the engine's install is made of, as the pins and lists the app ships say it. */
export interface EngineSources {
  readonly pins: EnginePins;
  /** The file list of each pinned source, by its commit. */
  readonly fileLists: ReadonlyMap<string, FileList>;
  /** The wheel file names of every torch build. */
  readonly wheelFiles: readonly string[];
  readonly python: PythonArchive;
}

/** The longest folders an engine install allows, in characters with no backslash at the end. */
export interface EngineFolderLimits {
  /** The engine's home (`<home>\ComfyUI`, `<home>\.venv`, …). */
  readonly home: number;
  /** The folder for engines and models, when a build's home is `<folder>\engines\comfy-<tag>-<lock8>`. */
  readonly local: number;
}

/**
 * The longest engine home and folder for engines and models under which every path the install writes stays within
 * {@link WINDOWS_PATH_LIMIT}: ComfyUI's and the packs' files (a Python file with its bytecode), the venv's packages
 * ({@link SITE_PACKAGES_DEEPEST}), the wheels and the Python archive of the install's cache. Pure.
 */
export const engineFolderLimitsOf = (sources: EngineSources): EngineFolderLimits => {
  const stand = 'H:\\h';
  const layout = engineLayout(stand);
  const below = (path: string): number => path.length - stand.length;
  const inside = (folder: string, path: string): string => join(folder, ...path.split('/'));
  const deepest: number[] = [
    below(join(layout.venvDir, 'Lib', 'site-packages')) + 1 + SITE_PACKAGES_DEEPEST,
    below(join(layout.pythonMirror, sources.python.release, sources.python.file)),
    ...sources.wheelFiles.map((file) => below(join(layout.wheelsDir, file))),
  ];
  const sourcesOfFolders: [string, readonly string[]][] = [];
  for (const [commit, list] of sources.fileLists) {
    const pack = sources.pins.packs.find((one) => one.commit === commit);
    const folder = pack === undefined ? layout.comfyDir : join(stand, 'custom_nodes', pack.name);
    sourcesOfFolders.push([folder, list.files.map((file) => file.path)]);
  }
  for (const [folder, paths] of sourcesOfFolders) {
    for (const path of paths) {
      deepest.push(below(inside(folder, path)));
      if (path.endsWith('.py')) {
        const at = path.lastIndexOf('/') + 1;
        const bytecode = `${path.slice(0, at)}__pycache__/${path.slice(at, -3)}.cpython-312.pyc`;
        deepest.push(below(inside(folder, bytecode)));
      }
    }
  }
  const longest = deepest.reduce((most, length) => Math.max(most, length), 0);
  const buildHome = `\\engines\\comfy-${sources.pins.comfyui.tag}-${'0'.repeat(8)}${BUILD_NUMBER}`;
  return {
    home: WINDOWS_PATH_LIMIT - longest,
    local: WINDOWS_PATH_LIMIT - longest - buildHome.length,
  };
};

/**
 * The limits of the engine in `resources` (the app's engine files): its pins, their file lists, the wheel list of every torch build
 * and the Python archive.
 * @throws Error when a file is missing or is not what it says it is
 */
export const engineFolderLimits = async (resources: string): Promise<EngineFolderLimits> => {
  const pins = await readEnginePins(resources);
  const fileLists = new Map<string, FileList>();
  for (const source of sourcesOf(pins)) {
    fileLists.set(source.commit, await readFileList(resources, source.commit));
  }
  const wheelFiles: string[] = [];
  for (const build of Object.values(TORCH_BUILDS)) {
    const list = await readWheelList(join(resources, wheelListFile(build.lock)));
    wheelFiles.push(...list.files.map((file) => file.file));
  }
  const python = await readPythonArchive(join(resources, PYTHON_ARCHIVE_FILE));
  return engineFolderLimitsOf({ pins, fileLists, wheelFiles, python });
};
