import type { downloads as ukSibling } from '../../../uk/web/entities/downloads.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/downloads`. */
export const downloads = {
  stopped: 'Download stopped',
  leftovers: 'Unfinished',
  resume: 'Resume',
  dismissFailed: 'Could not dismiss',
  updateInstaller: (args: { product: string; version: string }): string =>
    `${args.product} ${args.version} update`,
  keptInstaller: 'Installer of the current version',
  engineComfy: 'ComfyUI engine',
  engineNodes: (name: string): string => `${name} nodes`,
  llamaBuild: 'llama.cpp',
  llamaCuda: 'CUDA runtime',
  enginePython: (version: string): string => `Python ${version}`,
  enginePackages: (build: string): string => `Engine packages (${build})`,
} satisfies Words<typeof ukSibling>;
