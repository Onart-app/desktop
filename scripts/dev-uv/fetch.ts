/**
 * The pinned uv for the repo's own studio: what `scripts/dev-uv.ts` does. The studio run from the repo installs the engine with
 * the same uv an installed app ships (`UV_PIN`), kept under `<repo>/.cache/tools/uv/<version>/`. Nothing is installed outside the
 * repo and PATH is never touched.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { devUvExe, UV_PIN } from '../../packages/infra/src/engine/install/pins.ts';
import { fetchPinned } from '../build-app/steps.ts';

import type { UvPin } from '../../packages/infra/src/engine/install/pins.ts';

/** Where the pinned uv lives under a repo root, and the zip it is unpacked from. */
export interface DevUvPlan {
  readonly version: string;
  /** The folder of this version. */
  readonly dir: string;
  readonly exe: string;
  readonly zip: string;
}

/** The files of the pinned uv under `root`. */
export const devUvPlan = (root: string, pin: UvPin = UV_PIN): DevUvPlan => {
  const exe = devUvExe(root, pin.version);
  const dir = dirname(exe);
  return { version: pin.version, dir, exe, zip: join(dir, 'uv.zip') };
};

/** What the tool does to the machine; the entry wires the real ones and a test its own. */
export interface DevUvPorts {
  /** Fetches the zip (the one network call). */
  readonly fetcher: typeof fetch;
  /** Unpacks `uv.exe` from `zip` into `dir`. */
  readonly unpack: (zip: string, dir: string) => void;
  /** What `uv --version` says of `exe`. */
  readonly versionOf: (exe: string) => string;
}

/** The ports of a real run: Windows' own `tar.exe` unpacks, the exe itself says its version. */
export const realPorts = (): DevUvPorts => ({
  fetcher: fetch,
  unpack: (zip, dir) => {
    const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    execFileSync(tar, ['-xf', zip, '-C', dir, 'uv.exe'], { stdio: 'pipe' });
  },
  versionOf: (exe) => execFileSync(exe, ['--version'], { encoding: 'utf8' }),
});

/** Whether `exe` is there and says the pinned version. */
const isPinned = (plan: DevUvPlan, ports: DevUvPorts): boolean => {
  if (!existsSync(plan.exe)) return false;
  try {
    return ports.versionOf(plan.exe).startsWith(`uv ${plan.version}`);
  } catch {
    // an exe that does not start is as good as absent: it is fetched again
    return false;
  }
};

/**
 * Puts the pinned uv at `plan.exe`: the zip is fetched once and kept only when its bytes hash to the pin's sha256 and weigh its
 * size, `uv.exe` is unpacked from it, and the unpacked exe must say the pinned version, else it is removed and the run fails.
 * Returns `present` when a good copy was already there, `fetched` otherwise.
 */
export const fetchDevUv = async (
  plan: DevUvPlan,
  ports: DevUvPorts,
  pin: UvPin = UV_PIN,
): Promise<'present' | 'fetched'> => {
  if (isPinned(plan, ports)) return 'present';
  mkdirSync(plan.dir, { recursive: true });
  await fetchPinned(pin.zip, plan.zip, ports.fetcher);
  const size = statSync(plan.zip).size;
  if (size !== pin.zip.size) {
    rmSync(plan.zip, { force: true });
    throw new Error(
      `${pin.zip.url} weighs ${String(size)} bytes, the pin is ${String(pin.zip.size)}`,
    );
  }
  ports.unpack(plan.zip, plan.dir);
  if (!isPinned(plan, ports)) {
    rmSync(plan.exe, { force: true });
    throw new Error(`the unpacked uv does not say ${plan.version}`);
  }
  return 'fetched';
};
