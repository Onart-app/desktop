/**
 * The model files already placed in the model folders: every adapter manifest's `sources`, every entry's, and the
 * post-processing list. The planner puts a colliding file in its own sub-folder, and a gate test refuses any clash left over.
 */
import { baseName } from './files.ts';

import type { KnownFile } from './files.ts';

/** The part of a manifest that places files: its id and `sources`. */
export interface SourcesJson {
  readonly id?: string;
  readonly sources?:
    | Record<
        string,
        {
          folder: string;
          variants: ({ url: string; sha256: string } | { file: string; sha256: string })[];
        }
      >
    | undefined;
}

/** A manifest with the owner its files are shown under when the manifest names no id. */
export interface OwnedManifest {
  readonly manifest: SourcesJson;
  readonly owner: string;
}

/** The files a manifest's `sources` places, keyed by their role folder. */
function manifestFiles({ manifest, owner }: OwnedManifest): KnownFile[] {
  return Object.values(manifest.sources ?? {}).flatMap((role) =>
    role.variants.map((variant) => ({
      folder: role.folder,
      name:
        'file' in variant
          ? variant.file
          : decodeURIComponent(baseName(new URL(variant.url).pathname)),
      sha256: variant.sha256,
      owner: manifest.id ?? owner,
    })),
  );
}

/**
 * Every file the manifests place and the post-processing list holds, except those of the manifest `exceptId` (the entry being
 * re-built).
 */
export function knownFiles(
  manifests: readonly OwnedManifest[],
  postprocess: readonly KnownFile[],
  exceptId?: string,
): KnownFile[] {
  return [
    ...manifests
      .filter(({ manifest }) => exceptId === undefined || manifest.id !== exceptId)
      .flatMap(manifestFiles),
    ...postprocess,
  ];
}

/**
 * Two files of the same (folder, name), compared as Windows does, with different sha256: the later one would shadow the first in
 * the engine's choice list. One line per clash.
 */
export function findClashes(known: readonly KnownFile[]): string[] {
  const seen = new Map<string, KnownFile>();
  const clashes: string[] = [];
  for (const file of known) {
    const key = `${file.folder}/${file.name}`.toLowerCase();
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, file);
    } else if (first.sha256 !== file.sha256) {
      clashes.push(
        `${key}: ${first.owner} (${first.sha256.slice(0, 8)}) vs ${file.owner} (${file.sha256.slice(0, 8)})`,
      );
    }
  }
  return clashes;
}
