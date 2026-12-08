import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord } from '@onart/contracts';
import { SECRET_MIN_CHARS, secretValuesOf } from '@onart/core';

import type { TransferTable } from '@onart/core';

/** What stands in a report wherever a secret was. */
const SECRET_MARK = '[key]';

/** A private key written whole (PEM), also when a log escaped its line breaks. */
const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
/** The credentials after `Bearer` or `Basic`, as an `Authorization` header carries them. */
const SCHEMED_CREDENTIALS = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
/**
 * Any other value of an `Authorization` header or field, with or without a scheme of its own (`Key`, `Token`), written as a header
 * (`:`), a query or form (`=`), a raw header pair (`'authorization', '…'`) or a map (`=>`).
 */
const AUTHORIZATION_VALUE =
  /(authorization["']?\s*(?:=>|[:=,])\s*["']?(?:[A-Za-z][\w-]*\s+)?)(?!\[key\])[^\s"',;}]{8,}/gi;

/** A file's text, or nothing when it is not there or cannot be read (a PC without that secret holds none of it). */
const textOf = (file: string): Promise<string> => readFile(file, 'utf8').catch(() => '');

/** The JSON of a file, or undefined when it is not there or is no JSON object. */
const jsonOf = async (file: string): Promise<Record<string, unknown> | undefined> => {
  const text = await textOf(file);
  try {
    // a file saved by a Windows editor may begin with a byte-order mark, which JSON refuses
    const parsed: unknown = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined; // a missing or broken file holds no secret to blank
  }
};

/** The texts of the remembered devices: each token's hash and the password fingerprint it is bound to. */
const deviceSecrets = async (dataDir: string): Promise<string[]> => {
  const file = await jsonOf(join(dataDir, 'devices.json'));
  const devices = Array.isArray(file?.devices) ? file.devices : [];
  return devices.flatMap((device: unknown) =>
    isRecord(device)
      ? [device.id, device.bound].filter((value): value is string => typeof value === 'string')
      : [],
  );
};

/** The studio's private keys of its https door: each whole, and each line of its body. */
const keySecrets = async (dataDir: string): Promise<string[]> => {
  const folder = join(dataDir, 'tls');
  const names = await readdir(folder).catch((): string[] => []);
  const texts = await Promise.all(
    names.filter((name) => name.endsWith('.key')).map((name) => textOf(join(folder, name))),
  );
  return texts.flatMap((text) => {
    const body = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('-----'));
    return [text.trim(), body.join(''), ...body];
  });
};

/** The window's agent tokens. */
const tokenSecrets = (dataDir: string): Promise<string[]> =>
  Promise.all(
    ['token', 'owner-token'].map(async (name) =>
      (await textOf(join(dataDir, 'shell', 'agent', name))).trim(),
    ),
  );

/**
 * Every secret this PC's data folder holds, read once: the keys `config.json` keeps (by the settings export's table), the device
 * sessions, the https door's private keys and the window's agent tokens. Longest first, so a key that holds another is blanked whole.
 */
export const readSecrets = async (dataDir: string, table: TransferTable): Promise<string[]> => {
  const config = (await jsonOf(join(dataDir, 'config.json'))) ?? {};
  const all = [
    ...secretValuesOf(config, table),
    ...(await deviceSecrets(dataDir)),
    ...(await keySecrets(dataDir)),
    ...(await tokenSecrets(dataDir)),
  ];
  const kept = new Set(all.filter((text) => text.length >= SECRET_MIN_CHARS));
  // a log written as JSON holds a secret with its quotes and backslashes escaped
  for (const text of [...kept]) kept.add(JSON.stringify(text).slice(1, -1));
  return [...kept].sort((a, b) => b.length - a.length);
};

/** `text` with every secret, private key block and `Authorization` or `Bearer` value replaced by {@link SECRET_MARK}. */
export const blankSecrets = (text: string, secrets: readonly string[]): string => {
  let out = text.replace(PRIVATE_KEY_BLOCK, SECRET_MARK);
  for (const secret of secrets) out = out.replaceAll(secret, SECRET_MARK);
  return out
    .replace(SCHEMED_CREDENTIALS, `$1 ${SECRET_MARK}`)
    .replace(AUTHORIZATION_VALUE, `$1${SECRET_MARK}`);
};
