import { loadSharp } from '../files/sharp-resizer.ts';
import { makeRunClientEngine } from './paid-call-engine.ts';
import { providerFailureOf } from './provider-wire.ts';
import { referenceMime, splitReferences, stagedReferences } from './remote-references.ts';

import type { IdeogramClient, IdeogramFile, IdeogramRequest } from './ideogram-client.ts';
import type { RemoteCall, RemoteFiles } from './remote-engine.ts';
import type { Engine } from '@onart/core';

/** What `makeIdeogramEngine` needs. */
export interface IdeogramEngineOptions extends RemoteFiles {
  readonly client: IdeogramClient;
}

/** The start of the path of the endpoint that edits a picture (it takes the picture, a mask and references). */
const EDIT_PATH = 'precise-edit/';

/** The multipart fields the pictures of an edit ride in. */
const FILE_FIELD = { base: 'image', reference: 'reference_images', mask: 'mask' } as const;

/**
 * The studio's mask as the endpoint reads one: it paints black where the picture is edited and white where it is kept, the opposite of the
 * studio's (its red channel is white where the picture may change), as a PNG.
 */
const maskFile = async (call: RemoteCall, name: unknown): Promise<IdeogramFile[]> => {
  if (typeof name !== 'string') {
    return [];
  }
  const [picture] = await stagedReferences('ideogram', call, [name]);
  try {
    const bytes = await (
      await loadSharp()
    )(picture?.bytes)
      .extractChannel('red')
      .negate()
      .png()
      .toBuffer();
    return [{ field: FILE_FIELD.mask, name: 'mask.png', bytes, mime: 'image/png' }];
  } catch (error) {
    throw providerFailureOf('ideogram', 'other', 'the mask cannot be read', error);
  }
};

/**
 * The request a job sends: the adapter's input as text fields, and for an edit its staged pictures as files: the first is the picture
 * edited (`image`), the others references that stay as they are, and the mask. A picture that cannot be read ends the job before
 * anything is sent.
 * @throws {AppError} `PROVIDER_FAILED` `other` for a picture that cannot be read.
 */
const requestOf = async (call: RemoteCall): Promise<IdeogramRequest> => {
  const { input, names } = splitReferences(call.input);
  const { mask, ...fields } = input;
  const edits = call.endpoint.startsWith(EDIT_PATH);
  const staged = edits ? await stagedReferences('ideogram', call, names) : [];
  const [base, ...references] = staged;
  return {
    path: call.endpoint,
    fields: Object.fromEntries(
      Object.entries(fields).flatMap(([name, value]) =>
        typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
          ? [[name, String(value)]]
          : [],
      ),
    ),
    files: [
      ...(base === undefined
        ? []
        : [
            {
              field: FILE_FIELD.base,
              name: base.name,
              bytes: base.bytes,
              mime: referenceMime(base.name),
            },
          ]),
      ...references.map((one) => ({
        field: FILE_FIELD.reference,
        name: one.name,
        bytes: one.bytes,
        mime: referenceMime(one.name),
      })),
      ...(edits ? await maskFile(call, mask) : []),
    ],
  };
};

/**
 * The engine of Ideogram's models: the price of a call is quoted first, then one asynchronous POST a frame, the generation read until it
 * is completed, the picture fetched at once and filed as a PNG (`makeRunClientEngine`). The pictures of an edit go as the files of its
 * multipart body.
 */
export const makeIdeogramEngine = (options: IdeogramEngineOptions): Engine =>
  makeRunClientEngine('ideogram', options, requestOf);
