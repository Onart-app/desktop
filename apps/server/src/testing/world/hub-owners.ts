import { makeSampleImage } from '@onart/infra/testing';

import type { FakeOwner } from '../fake-hf.ts';

/** A square picture of an account, tinted by `seed` (a high one: the low ones are near black). */
const picture = (seed: number): Promise<Buffer> =>
  makeSampleImage({ format: 'png', width: 128, height: 128, seed });

/**
 * The accounts of the world's Hugging Face (the avatar answers behind the catalogs' author pictures): organisations and users
 * with a picture of their own, `acme` with only the generated one (its LoRAs show the icon), and every other author unknown
 * (404, so the icon shows too).
 */
export const worldOwners = async (): Promise<Record<string, FakeOwner>> => ({
  unsloth: { kind: 'organization', picture: await picture(100) },
  Qwen: { kind: 'organization', picture: await picture(150) },
  'world-labs': { kind: 'organization', picture: await picture(90) },
  'night-owl': { kind: 'user', picture: await picture(180) },
  acme: { kind: 'user' },
});
