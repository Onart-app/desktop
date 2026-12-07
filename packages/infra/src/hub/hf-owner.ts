import { AppError } from '@onart/contracts';
import { z } from 'zod';

import { cancelBody } from './hf-body.ts';
import { hubFailure } from './hf-errors.ts';
import { jsonOf } from './hf-urls.ts';

import type { HfHttp } from './hf-http.ts';

/** A Hugging Face user or organisation name: word characters, dots and dashes, never `.` or `..`. */
const OWNER = /^[\w.-]{1,96}$/;

const AvatarSchema = z.object({ avatarUrl: z.string().min(1) });

/** The API path segment of each kind of owner. */
const SEGMENT = { organization: 'organizations', user: 'users' } as const;

/** The `avatar` call of core's `HubOwnerClient`, over Hugging Face. */
export interface OwnerReader {
  avatar(kind: keyof typeof SEGMENT, name: string, signal?: AbortSignal): Promise<string | null>;
}

/**
 * The `avatar` call of core's `HubOwnerClient`: `GET /api/organizations|users/<name>/avatar` answers `{ avatarUrl }`, or 404 when
 * there is no such account of that kind. Never a URL from the name: it must be a Hugging Face account name first.
 * @throws {AppError} `INVALID_INPUT` for a name that is not one; the client's `offline`, `rate-limited`, `http` and `format` failures.
 */
export function makeOwnerReader(http: HfHttp, baseUrl: string): OwnerReader {
  return {
    avatar: async (kind, name, signal) => {
      if (!OWNER.test(name) || name === '.' || name === '..') {
        throw new AppError('INVALID_INPUT', `${name} is not a Hugging Face account name`);
      }
      return http.run(
        async (call) => {
          const response = await call.get(`${baseUrl}/api/${SEGMENT[kind]}/${name}/avatar`, {
            accept: [404],
          });
          if (response.status === 404) {
            await cancelBody(response);
            return null;
          }
          const parsed = AvatarSchema.safeParse(await jsonOf(response));
          if (!parsed.success) {
            throw hubFailure('format', `The Hugging Face answer for ${name} is not an avatar`);
          }
          return parsed.data.avatarUrl;
        },
        { signal },
      );
    },
  };
}
