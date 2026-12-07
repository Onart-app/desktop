import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * The password for other devices, as the studio keeps it: a salted scrypt hash, never the password.
 * The stored form is `scrypt$<N>$<r>$<p>$<salt>$<hash>` (base64url), so the cost can be raised later and an older hash
 * still verifies. Hashing and checking run on libuv's thread pool, not on the event loop.
 */

/** The cost of a new hash: 16 MiB of memory (128·N·r), well inside Node's 32 MiB default `maxmem`. */
const COST = { N: 16_384, r: 8, p: 1 } as const;
/** The most memory a stored hash may ask for when it is checked (128·N·r), 64 MiB: four times today's. */
const MAX_MEMORY = 64 * 1024 * 1024;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const PREFIX = 'scrypt';

const derive = (
  password: string,
  salt: Buffer,
  cost: { N: number; r: number; p: number },
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scrypt(
      password.normalize('NFKC'),
      salt,
      KEY_BYTES,
      { ...cost, maxmem: 128 * cost.N * cost.r * 2 },
      (error, key) => {
        if (error === null) {
          resolve(key);
        } else {
          reject(error);
        }
      },
    );
  });

/** The salted hash of `password`, in the stored form. A new salt each call: the same password never hashes twice alike. */
export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, COST);
  return [
    PREFIX,
    String(COST.N),
    String(COST.r),
    String(COST.p),
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
};

/** The parts of a stored hash, or `undefined` for text that is not one. */
const parse = (
  stored: string,
): { cost: { N: number; r: number; p: number }; salt: Buffer; key: Buffer } | undefined => {
  const [prefix, n, r, p, salt, key, ...rest] = stored.split('$');
  if (prefix !== PREFIX || rest.length > 0 || salt === undefined || key === undefined) {
    return undefined;
  }
  const cost = { N: Number(n), r: Number(r), p: Number(p) };
  const sane = [cost.N, cost.r, cost.p].every((value) => Number.isInteger(value) && value > 0);
  // a hand-edited config must not make the studio allocate gigabytes for a check: scrypt's memory is 128·N·r bytes
  if (!sane || cost.p > 16 || 128 * cost.N * cost.r > MAX_MEMORY) {
    return undefined;
  }
  return { cost, salt: Buffer.from(salt, 'base64url'), key: Buffer.from(key, 'base64url') };
};

/**
 * Whether `password` is the one `stored` was made from. The two keys are compared in constant time; a stored text that
 * is no hash of ours never matches (and costs no scrypt run).
 */
export const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const parsed = parse(stored);
  if (parsed === undefined || parsed.key.length === 0) {
    return false;
  }
  const key = await derive(password, parsed.salt, parsed.cost);
  return key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
};

/**
 * A short fingerprint of a stored hash: the device sessions are bound to it. A new password has a new salt, so every
 * session made under the old hash stops matching — changing the password or switching it off signs every device out with no
 * list to clear. A hash of the hash, so the file of sessions says nothing about the password.
 */
export const fingerprintOf = (stored: string): string =>
  createHash('sha256').update(stored).digest('hex').slice(0, 16);

/** A new device token: 32 random bytes, base64url. It lives in the device's cookie; the studio keeps only {@link tokenId}. */
export const newDeviceToken = (): string => randomBytes(32).toString('base64url');

/** What the studio stores of a device token: its SHA-256. The token is random, so a plain hash is enough. */
export const tokenId = (token: string): string => createHash('sha256').update(token).digest('hex');
