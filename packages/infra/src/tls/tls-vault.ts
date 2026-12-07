import { randomBytes, X509Certificate } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { AppError } from '@onart/contracts';

import { writeAtomic } from '../files/atomic-file.ts';
import { renameRetrying } from '../files/rename-retrying.ts';
import { systemKeyRights } from './key-rights.ts';
import {
  keyPairFromPem,
  makeKeyPair,
  makeLeafCertificate,
  makeRootCertificate,
  privateKeyPem,
  toPem,
} from './certificates.ts';

import type { TlsLeaf, TlsRoot, TlsVault } from '@onart/core';
import type { KeyPair } from './certificates.ts';
import type { KeyRights } from './key-rights.ts';

/** The files of the vault, in its folder. The root's certificate is written last: it is the mark that a root exists. */
const FILES = {
  rootKey: 'root.key',
  rootCert: 'root.crt',
  leafKey: 'leaf.key',
  leafCert: 'leaf.crt',
} as const;

/** The names of a certificate's subjectAltName: `IP Address:1.2.3.4, DNS:name` as Node prints it. */
const namesOf = (cert: X509Certificate): string[] =>
  (cert.subjectAltName ?? '')
    .split(', ')
    .map((entry) => entry.replace(/^(?:IP Address|DNS):/, ''))
    .filter((name) => name !== '')
    .sort();

/** A file's text, or `undefined` when it is not there or cannot be read. */
const textOf = (file: string): Promise<string | undefined> =>
  readFile(file, 'utf8').catch(() => undefined);

/** The stored root with its key; `undefined` unless both files are there and belong together. */
const loadRoot = async (
  dir: string,
): Promise<{ root: TlsRoot; keys: KeyPair; cert: X509Certificate } | undefined> => {
  const [certPem, keyPem] = await Promise.all([
    textOf(join(dir, FILES.rootCert)),
    textOf(join(dir, FILES.rootKey)),
  ]);
  if (certPem === undefined || keyPem === undefined) {
    return undefined;
  }
  try {
    const cert = new X509Certificate(certPem);
    const keys = keyPairFromPem(keyPem);
    if (!cert.checkPrivateKey(keys.privateKey)) {
      return undefined;
    }
    return {
      root: { certPem, fingerprint: cert.fingerprint256, notAfter: new Date(cert.validTo) },
      keys,
      cert,
    };
  } catch {
    // a file that is not a certificate or a key of ours: the studio makes a new root; nothing is lost that was usable
    return undefined;
  }
};

/**
 * Writes the root's key so that no one but the running user ever reads it: an empty temp file gets the rights first, the key goes
 * in after, and the rename puts it in place. A key whose rights cannot be set is not kept.
 * @throws {AppError} `INTERNAL` when the rights cannot be set or the disk refuses the write.
 */
const writeSecret = async (file: string, content: string, rights: KeyRights): Promise<void> => {
  const temp = `${file}.${randomBytes(4).toString('hex')}.part`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temp, '');
    await rights.restrict(temp);
    await writeFile(temp, content);
    await renameRetrying(temp, file);
  } catch (error) {
    await unlink(temp).catch(() => undefined); // our own temp file: nothing is lost if it is already gone
    throw new AppError('INTERNAL', `Cannot write ${file} with rights for this user alone`, {
      details: { path: file },
      cause: error,
    });
  }
};

/**
 * Makes sure the stored key `file` is readable by the running user alone: one that others can read is made private.
 * @throws {AppError} `INTERNAL` when its rights cannot be set (the key is then not used).
 */
const secureStoredKey = async (file: string, rights: KeyRights): Promise<void> => {
  try {
    if (!(await rights.isRestricted(file))) {
      await rights.restrict(file);
      if (!(await rights.isRestricted(file))) {
        throw new Error('the rights stayed open after they were set');
      }
    }
  } catch (error) {
    throw new AppError(
      'INTERNAL',
      `The root's key ${file} is open to other users and its rights cannot be set`,
      { details: { path: file }, cause: error },
    );
  }
};

/**
 * The studio's own certificate authority as files in `dir` (`<data>/tls`): a P-256 root and a leaf, each as a key and a
 * certificate, written atomically. The root's key never leaves this module: `readRoot` answers the certificate only. A leaf
 * that the stored root did not sign, or whose key does not fit it, reads as no leaf. `root.key` is readable and writable only by the
 * user who runs the studio: set when it is written, and checked (and set again) the first time a start of the studio uses it.
 */
export const makeTlsVault = (dir: string, rights: KeyRights = systemKeyRights): TlsVault => {
  let checked = false;

  /** The stored root with its key, after the key's rights were checked once: a key others can read is made private, or the call fails. */
  const loadGuarded = async (): Promise<Awaited<ReturnType<typeof loadRoot>>> => {
    const stored = await loadRoot(dir);
    if (stored === undefined || checked) {
      return stored;
    }
    await secureStoredKey(join(dir, FILES.rootKey), rights);
    checked = true;
    return stored;
  };

  return {
    readRoot: async () => (await loadRoot(dir))?.root,

    makeRoot: async (now, days) => {
      const keys = makeKeyPair();
      const der = makeRootCertificate(keys, now, days);
      const certPem = toPem(der);
      await writeSecret(join(dir, FILES.rootKey), privateKeyPem(keys.privateKey), rights);
      checked = true;
      await writeAtomic(join(dir, FILES.rootCert), certPem);
      const cert = new X509Certificate(certPem);
      return { certPem, fingerprint: cert.fingerprint256, notAfter: new Date(cert.validTo) };
    },

    readLeaf: async () => {
      const stored = await loadGuarded();
      const [certPem, keyPem] = await Promise.all([
        textOf(join(dir, FILES.leafCert)),
        textOf(join(dir, FILES.leafKey)),
      ]);
      if (stored === undefined || certPem === undefined || keyPem === undefined) {
        return undefined;
      }
      try {
        const cert = new X509Certificate(certPem);
        const signed = cert.verify(stored.keys.publicKey);
        if (!signed || !cert.checkPrivateKey(keyPairFromPem(keyPem).privateKey)) {
          return undefined;
        }
        return { certPem, keyPem, names: namesOf(cert), notAfter: new Date(cert.validTo) };
      } catch {
        // unreadable leaf files: a new leaf is made
        return undefined;
      }
    },

    makeLeaf: async (names, now, days) => {
      const stored = await loadGuarded();
      if (stored === undefined) {
        throw new AppError('INTERNAL', 'The root must be made before a leaf');
      }
      const keys = makeKeyPair();
      const der = makeLeafCertificate({
        keys,
        root: stored.keys,
        names,
        now,
        days,
        rootEnd: stored.root.notAfter,
      });
      const leaf: TlsLeaf = {
        certPem: toPem(der),
        keyPem: privateKeyPem(keys.privateKey),
        names: namesOf(new X509Certificate(der)),
        notAfter: new Date(new X509Certificate(der).validTo),
      };
      await writeAtomic(join(dir, FILES.leafKey), leaf.keyPem);
      await writeAtomic(join(dir, FILES.leafCert), leaf.certPem);
      return leaf;
    },
  };
};
