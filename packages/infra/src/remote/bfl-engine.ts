import { loadSharp } from '../files/sharp-resizer.ts';
import { makeRunClientEngine } from './paid-call-engine.ts';
import { providerFailureOf } from './provider-wire.ts';
import { stagedReferences } from './remote-references.ts';

import type { BflClient, BflRequest } from './bfl-client.ts';
import type { RemoteCall, RemoteFiles } from './remote-engine.ts';
import type { Engine } from '@onart/core';

/** What `makeBflEngine` needs. */
export interface BflEngineOptions extends RemoteFiles {
  readonly client: BflClient;
}

/** The fields of a job's input that name staged pictures, which the request carries as the pictures themselves. */
const PICTURE_FIELDS: readonly string[] = ['references', 'referenceField', 'mask'];

/** The reference pictures as the endpoint takes them: base64 in `images` (FLUX 3.x), or one numbered field a picture (`input_image`, `input_image_2`: Kontext). */
const referenceFields = (
  field: unknown,
  pictures: readonly string[],
): Record<string, string | string[]> => {
  if (field === 'input_image') {
    return Object.fromEntries(
      pictures.map((picture, at) => [at === 0 ? field : `${field}_${String(at + 1)}`, picture]),
    );
  }
  return pictures.length === 0 ? {} : { images: [...pictures] };
};

/** The studio's mask as the endpoint reads one: its red channel as a grey picture (white where the picture may change), base64. */
const maskField = async (call: RemoteCall, name: unknown): Promise<{ mask?: string }> => {
  if (typeof name !== 'string') {
    return {};
  }
  const [picture] = await stagedReferences('bfl', call, [name]);
  try {
    const grey = await (await loadSharp())(picture?.bytes).extractChannel('red').png().toBuffer();
    return { mask: grey.toString('base64') };
  } catch (error) {
    throw providerFailureOf('bfl', 'other', 'the mask cannot be read', error);
  }
};

/**
 * The request a job sends: the adapter's input as it stands, its staged reference names replaced by their pictures as base64, and its
 * mask (a staged picture's name) by that picture's red channel. A picture that cannot be read ends the job before anything is sent.
 * @throws {AppError} `PROVIDER_FAILED` `other` for a picture that cannot be read.
 */
const requestOf = async (call: RemoteCall): Promise<BflRequest> => {
  const { references, referenceField, mask } = call.input;
  const names = Array.isArray(references)
    ? references.filter((name): name is string => typeof name === 'string')
    : [];
  const staged = await stagedReferences('bfl', call, names);
  return {
    endpoint: call.endpoint,
    body: {
      ...Object.fromEntries(
        Object.entries(call.input).filter(([name]) => !PICTURE_FIELDS.includes(name)),
      ),
      ...referenceFields(
        referenceField,
        staged.map((one) => Buffer.from(one.bytes).toString('base64')),
      ),
      ...(await maskField(call, mask)),
    },
  };
};

/**
 * The engine of Black Forest Labs' models: one POST a frame, the result read until the sample is ready, the sample fetched at once and
 * filed as a PNG (`makeRunClientEngine`). The references go as base64 in the request's own fields, and a mask as its red channel.
 */
export const makeBflEngine = (options: BflEngineOptions): Engine =>
  makeRunClientEngine('bfl', options, requestOf);
