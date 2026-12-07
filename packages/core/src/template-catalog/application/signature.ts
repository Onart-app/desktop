import { mainFileOf, readFileHeader } from '../domain/signature.ts';

import type { FileSignature, TemplateEntry } from '@onart/contracts';
import type { FileHeaderReader } from './ports.ts';

/**
 * The architecture signature of an entry's main file, read from its header over Hugging Face. A stored entry of the same main file
 * (same sha256) already holds it: that one is taken and nothing is read, so an unchanged catalog costs no request. `undefined` when
 * the entry has no file to read, there is no reader, the network did not answer, or the file is no safetensors: the caller keeps
 * what it knew and the next refresh judges again.
 */
export async function signatureOf(
  read: FileHeaderReader | undefined,
  entry: Pick<TemplateEntry, 'manifest' | 'bindings'>,
  previous: Pick<TemplateEntry, 'manifest' | 'bindings'> | undefined,
): Promise<FileSignature | undefined> {
  const file = mainFileOf(entry);
  if (file === undefined) {
    return undefined;
  }
  const known = previous?.manifest.catalog?.signature;
  if (known !== undefined && mainFileOf(previous ?? entry)?.sha256 === file.sha256) {
    return known;
  }
  if (read === undefined) {
    return undefined;
  }
  try {
    const { repo, revision, path, sha256 } = file;
    return readFileHeader(await read({ repo, revision, path, sha256 }))?.signature;
  } catch {
    // An unreadable header is a fact about this moment (or about a file that is no safetensors): the entry just has no signature yet.
    return undefined;
  }
}
