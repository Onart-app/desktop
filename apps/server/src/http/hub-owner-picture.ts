import { AppError } from '@onart/contracts';

import { errorResponse } from './errors.ts';
import { pictureOf } from './hub-image.ts';

import type { HubImageUseCase } from '@onart/core';
import type { Context } from 'hono';
import type { Logger } from 'pino';

/** A Hugging Face user or organisation name: word characters, dots and dashes, 1..96 long. */
const OWNER = /^[\w.-]{1,96}$/;

/** An owner's picture can change on Hugging Face, so the browser asks again after an hour (the address is kept for a week). */
const HOUR = 'public, max-age=3600';

const none = (): Response => new Response(null, { status: 204 });

/**
 * `GET /hub/owners/:name/picture` (`?w=256|768|1600` as `/hub/images/:key`): the Hugging Face picture of the organisation or user
 * `name`, served through the picture index and thumbnail cache of the entries' pictures. It is the catalogs' fallback for an
 * entry with no picture of its own, so «none» is an ordinary answer: 204 when the owner has no picture of their own (the
 * generated one counts as none), and also when Hugging Face cannot be reached or fails (a `warn` in the log). Only a name
 * that is no Hugging Face account name is `INVALID_INPUT`; no URL ever comes from the request.
 */
export const hubOwnerPictureHandler =
  (images: HubImageUseCase, log: Logger) =>
  async (c: Context): Promise<Response> => {
    const name = c.req.param('name') ?? '';
    if (!OWNER.test(name) || name === '.' || name === '..') {
      return errorResponse(new AppError('INVALID_INPUT', 'Not a Hugging Face account name'));
    }
    try {
      const key = await images.ownerKey(name);
      return (key === null ? null : await pictureOf(images, key, c, HOUR)) ?? none();
    } catch (error) {
      if (error instanceof AppError && error.code === 'INVALID_INPUT') {
        throw error;
      }
      log.warn({ err: error, owner: name }, "An owner's picture could not be read");
      return none();
    }
  };
