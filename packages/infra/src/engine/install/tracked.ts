import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { PYTHON_VERSION, RESOURCE_DIR } from './pins.ts';
import { VC_RUNTIME_FILES } from './vc-runtime.ts';

import type { EngineLayout } from './layout.ts';

/** The folder of the managed Python the venv stands on, or undefined when none is installed. */
export const basePythonDir = async (layout: EngineLayout): Promise<string | undefined> => {
  const base = (await readdir(layout.pythonDir).catch(() => [] as string[])).find((name) =>
    name.startsWith(`cpython-${PYTHON_VERSION}-`),
  );
  return base === undefined ? undefined : join(layout.pythonDir, base);
};

/**
 * What the install put in the engine home that the engine cannot run without, relative to the home with forward
 * slashes: the launcher and our nodes, the ComfyUI checkout's entry, the venv and its Python, and the managed Python
 * the venv stands on. The install record carries the list, and a reader checks it by looking for each (a stat, no
 * hashing), so an engine deleted by hand, whole or in part, reads as not installed.
 */
export const trackedFiles = async (layout: EngineLayout): Promise<string[]> => {
  const base = await basePythonDir(layout);
  const beside = base === undefined ? [] : await readdir(base).catch(() => [] as string[]);
  // the runtime beside the Python is ours only when `msvcp140.dll` is there too: the Python's own build ships `vcruntime140.dll` alone
  const copied = beside.includes(VC_RUNTIME_FILES[0])
    ? beside.filter((name) => (VC_RUNTIME_FILES as readonly string[]).includes(name))
    : [];
  const paths = [
    join(layout.home, 'launch.py'),
    join(layout.home, RESOURCE_DIR, '__init__.py'),
    join(layout.comfyDir, 'main.py'),
    layout.venvPython,
    join(layout.venvDir, 'pyvenv.cfg'),
    ...(base === undefined ? [] : [base, ...copied.map((name) => join(base, name))]),
  ];
  return paths.map((path) => relative(layout.home, path).replaceAll('\\', '/'));
};
