import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { AppError } from '@onart/contracts';
import { conflictRefusal } from '@onart/core';

import type { SessionKey } from '@onart/core';

/** The first bytes of every container: a magic that is no image format's («ONRT»), then the format's version. */
const HEADER = Buffer.from([0x4f, 0x4e, 0x52, 0x54, 1]);
/** AES-256-GCM: a 32-byte key, a fresh 12-byte IV per file, a 16-byte tag. */
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const ALGORITHM = 'aes-256-gcm';
/** Where the ciphertext starts: after the header and the IV. */
const BODY_AT = HEADER.length + IV_BYTES;

const closed = (): AppError =>
  conflictRefusal('anonymous', 'No anonymous session is open: its pictures stay sealed');

const damaged = (cause?: unknown): AppError =>
  new AppError('INTERNAL', 'A sealed session file could not be opened: it is not of this session', {
    cause,
  });

/**
 * core's `SessionKey` over `node:crypto`. `open` draws 32 random bytes that live in this closure alone: they
 * are never written, logged or returned, and `close` zeroes and drops the only reference. A container is its magic and
 * version, a fresh random IV, the AES-256-GCM ciphertext and the authentication tag; the header is bound to the tag as
 * additional data, so a changed header fails like a changed byte. `unseal` of anything that is no container of the held key
 * — another session's, cut short, changed — throws `INTERNAL`; with no key held both `seal` and `unseal` throw `CONFLICT`
 * `anonymous`.
 */
export const makeSessionKey = (): SessionKey => {
  let key: Buffer | undefined;
  const held = (): Buffer => {
    if (key === undefined) {
      throw closed();
    }
    return key;
  };
  return {
    get isOpen() {
      return key !== undefined;
    },
    open: () => {
      key ??= randomBytes(KEY_BYTES);
    },
    close: () => {
      key?.fill(0);
      key = undefined;
    },
    seal: (plain) => {
      const secret = held();
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, secret, iv);
      cipher.setAAD(HEADER);
      return Buffer.concat([HEADER, iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    },
    unseal: (sealed) => {
      const secret = held();
      if (
        sealed.length < BODY_AT + TAG_BYTES ||
        !Buffer.from(sealed.subarray(0, HEADER.length)).equals(HEADER)
      ) {
        throw damaged();
      }
      try {
        const decipher = createDecipheriv(
          ALGORITHM,
          secret,
          sealed.subarray(HEADER.length, BODY_AT),
        );
        decipher.setAAD(HEADER);
        decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
        return Buffer.concat([
          decipher.update(sealed.subarray(BODY_AT, sealed.length - TAG_BYTES)),
          decipher.final(),
        ]);
      } catch (error) {
        throw damaged(error);
      }
    },
  };
};
