import { parseTemplateUrl } from '../domain/files.ts';
import { vaeFileOf } from '../domain/entry-build.ts';
import { writesAlpha } from '../domain/vae-alpha.ts';

import type { PlannedRole } from '../domain/planned.ts';
import type { FileHeaderReader } from './ports.ts';

/**
 * Whether the VAE of a planned entry writes an alpha channel, read from its file's header. `false` when the entry has no VAE file to
 * read; `undefined` when the header could not be read (no reader, Hugging Face did not answer, the file has no header), so the
 * caller keeps what it knew and the next refresh judges again.
 */
export async function vaeWritesAlpha(
  read: FileHeaderReader | undefined,
  roles: readonly PlannedRole[],
): Promise<boolean | undefined> {
  const file = vaeFileOf(roles);
  if (file === undefined) {
    return false;
  }
  if (read === undefined) {
    return undefined;
  }
  try {
    const { repo, revision, path } = parseTemplateUrl(file.url);
    return writesAlpha(await read({ repo, revision, path, sha256: file.sha256 }));
  } catch {
    // An unreadable header is a fact about this moment (or about a file that is no safetensors): the entry just offers no transparency.
    return undefined;
  }
}
