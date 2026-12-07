import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

import { providerFailureOf } from './provider-wire.ts';

import type { RemoteCall } from './remote-engine.ts';

/** One reference picture of a call: the name its file has and its bytes. */
export interface RemoteReference {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** The picture types a reference file is sent as, by its extension. */
const MIME: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** The type a reference file is sent as, by its name's extension (a PNG for any other). */
export const referenceMime = (name: string): string =>
  MIME[extname(name).toLowerCase()] ?? 'image/png';

/**
 * A call's input without its `references` (the names of the pictures the adapter staged, which the provider is not sent as they are) and
 * those names; none for a text-to-image call.
 */
export const splitReferences = (
  input: Readonly<Record<string, unknown>>,
): { readonly input: Record<string, unknown>; readonly names: string[] } => ({
  input: Object.fromEntries(Object.entries(input).filter(([field]) => field !== 'references')),
  names: Array.isArray(input.references)
    ? input.references.filter((name): name is string => typeof name === 'string')
    : [],
});

/** The bytes of each named reference the job staged: its own bytes, else its file; a picture that cannot be read ends the job before anything is sent. */
export const stagedReferences = (
  provider: string,
  call: RemoteCall,
  names: readonly string[],
): Promise<RemoteReference[]> =>
  Promise.all(
    names.map(async (name) => {
      const staged = call.inputs.find((input) => input.name === name);
      if (staged === undefined) {
        throw providerFailureOf(provider, 'other', 'a reference picture was not staged');
      }
      try {
        return { name, bytes: staged.bytes ?? (await readFile(staged.source)) };
      } catch (error) {
        throw providerFailureOf(provider, 'other', 'a reference picture cannot be read', error);
      }
    }),
  );
