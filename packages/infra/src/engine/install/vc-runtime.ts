import { constants, existsSync } from 'node:fs';
import { chmod, copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The Visual C++ runtime files the engine's Python and llama-server need beside them on a PC that lacks the runtime: the first is
 * the one torch's loader asks for, the three together are what llama-server starts with.
 */
export const VC_RUNTIME_FILES = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'] as const;

/** The file whose presence in the system folder or beside the program says the PC has the runtime. */
const VC_PROBE_FILE = VC_RUNTIME_FILES[0];

/** The Windows system folder (`%SystemRoot%\System32`); only ever read. */
export const systemFolderOf = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): string => join(env.SystemRoot ?? env.windir ?? 'C:\\Windows', 'System32');

/** What {@link supplyVcRuntime} needs: where the bundled files are, the folder they go beside, the system folder it reads. */
export interface VcRuntimeSupply {
  /** The bundled `vc` folder of the layout; undefined in a dev run, which bundles none. */
  readonly vcDir: string | undefined;
  /** The folder of the program (the base Python, `llama-server.exe`): the files go into it. */
  readonly target: string;
  /** The system folder to look in (default: the real System32); a test passes a fake one. */
  readonly systemDir?: string | undefined;
}

/** What {@link supplyVcRuntime} found or did. */
export type VcRuntimeOutcome =
  /** The PC has the runtime (the system folder or the target holds it): nothing copied. */
  | { readonly state: 'present' }
  /** The runtime is missing and the build bundles none (a dev run): nothing copied, the run goes on. */
  | { readonly state: 'not-bundled' }
  /** The files copied into the target, by name (one already there is never overwritten). */
  | { readonly state: 'copied'; readonly files: readonly string[] };

/** The one decision «the runtime is missing»: neither the system folder nor the target holds `msvcp140.dll`. */
export const vcRuntimeMissing = (target: string, systemDir: string = systemFolderOf()): boolean =>
  !existsSync(join(systemDir, VC_PROBE_FILE)) && !existsSync(join(target, VC_PROBE_FILE));

/**
 * The one copy: when the runtime is missing, puts the bundled files beside the program; never overwrites a file already there and
 * never writes the system folder. A bundle that holds no `msvcp140.dll` (a dev run) is `not-bundled`.
 */
export const supplyVcRuntime = async (supply: VcRuntimeSupply): Promise<VcRuntimeOutcome> => {
  const { vcDir, target } = supply;
  if (!vcRuntimeMissing(target, supply.systemDir)) return { state: 'present' };
  if (vcDir === undefined || !existsSync(join(vcDir, VC_PROBE_FILE))) {
    return { state: 'not-bundled' };
  }
  await mkdir(target, { recursive: true });
  const copied: string[] = [];
  for (const name of VC_RUNTIME_FILES) {
    const from = join(vcDir, name);
    const to = join(target, name);
    if (!existsSync(from) || existsSync(to)) continue;
    await copyFile(from, to, constants.COPYFILE_EXCL);
    await chmod(to, 0o666); // the bundled copy is read-only; ours in the target goes with its folder
    copied.push(name);
  }
  return { state: 'copied', files: copied };
};

/** The note a step prints for an outcome; undefined when there is nothing to say. */
export const vcRuntimeNote = (outcome: VcRuntimeOutcome): string | undefined => {
  if (outcome.state === 'not-bundled') return 'runtime not bundled, skipped';
  if (outcome.state === 'copied') {
    return `copied ${outcome.files.join(', ')} beside the program (this PC lacks the Visual C++ runtime)`;
  }
  return undefined;
};
