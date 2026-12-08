import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
} from 'node:crypto';
import { isIPv4 } from 'node:net';

import { AppError } from '@onart/contracts';

import {
  bits,
  boolean,
  explicit,
  implicit,
  octets,
  oid,
  positiveInteger,
  sequence,
  set,
  smallInteger,
  time,
  utf8,
} from './asn1.ts';

import type { KeyObject } from 'node:crypto';

const DAY_MS = 24 * 60 * 60 * 1000;

/** How far back a certificate's start is put: a phone whose clock is a little behind still accepts it. */
const BACKDATE_MS = DAY_MS;

/** The name of the studio's root, as a device lists it among its authorities. */
const ROOT_NAME = 'Onart local root';

const OID = {
  ecdsaSha256: '1.2.840.10045.4.3.2',
  commonName: '2.5.4.3',
  subjectKeyId: '2.5.29.14',
  keyUsage: '2.5.29.15',
  subjectAltName: '2.5.29.17',
  basicConstraints: '2.5.29.19',
  authorityKeyId: '2.5.29.35',
  extendedKeyUsage: '2.5.29.37',
  serverAuth: '1.3.6.1.5.5.7.3.1',
} as const;

/** A key pair of the curve every browser takes: ECDSA P-256. */
export interface KeyPair {
  readonly privateKey: KeyObject;
  readonly publicKey: KeyObject;
}

/** Makes a P-256 key pair. */
export const makeKeyPair = (): KeyPair => generateKeyPairSync('ec', { namedCurve: 'P-256' });

/** A key pair from the PKCS#8 PEM of its private key (what the vault stores). */
export const keyPairFromPem = (pem: string): KeyPair => {
  const privateKey = createPrivateKey(pem);
  return { privateKey, publicKey: createPublicKey(privateKey) };
};

/** A private key as PKCS#8 PEM. */
export const privateKeyPem = (key: KeyObject): string =>
  key.export({ type: 'pkcs8', format: 'pem' });

const spkiOf = (key: KeyObject): Buffer => key.export({ type: 'spki', format: 'der' });

/** The key identifier (RFC 5280 §4.2.1.2 method 1): SHA-1 of the public point, the last 65 bytes of a P-256 SubjectPublicKeyInfo. */
const keyIdOf = (key: KeyObject): Buffer =>
  createHash('sha1').update(spkiOf(key).subarray(-65)).digest();

const nameOf = (commonName: string): Buffer =>
  sequence(set(sequence(oid(OID.commonName), utf8(commonName))));

const extension = (id: string, value: Buffer, critical: boolean): Buffer =>
  sequence(oid(id), ...(critical ? [boolean(true)] : []), octets(value));

/** A serial number: 16 random bytes whose first byte is neither zero nor has its top bit set, so the INTEGER is minimal and positive. */
const serialNumber = (): Buffer => {
  const bytes = randomBytes(16);
  bytes[0] = ((bytes[0] ?? 0) & 0x7f) | 0x40;
  return bytes;
};

/** Whether `name` can stand in a certificate as a DNS name (lower-case letters, digits, dots and hyphens); a leaf refuses any other. */
export const isDnsName = (name: string): boolean => /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(name);

/** One entry of subjectAltName: an IPv4 address as an iPAddress, anything else as a dNSName. */
const generalName = (name: string): Buffer => {
  if (isIPv4(name)) {
    return implicit(7, Buffer.from(name.split('.').map(Number)));
  }
  if (!isDnsName(name)) {
    throw new AppError('INVALID_INPUT', `"${name}" is not an IPv4 address or a DNS name`);
  }
  return implicit(2, Buffer.from(name, 'ascii'));
};

interface CertificateParts {
  readonly issuer: string;
  readonly subject: string;
  readonly subjectKey: KeyObject;
  readonly signer: KeyObject;
  readonly start: Date;
  readonly end: Date;
  readonly extensions: readonly Buffer[];
}

/** The certificate as DER: the to-be-signed part, the algorithm and the ECDSA signature of the signer's key. */
const certificate = (parts: CertificateParts): Buffer => {
  const algorithm = sequence(oid(OID.ecdsaSha256));
  const tbs = sequence(
    explicit(0, smallInteger(2)),
    positiveInteger(serialNumber()),
    algorithm,
    nameOf(parts.issuer),
    sequence(time(parts.start), time(parts.end)),
    nameOf(parts.subject),
    spkiOf(parts.subjectKey),
    explicit(3, sequence(...parts.extensions)),
  );
  const signature = sign('sha256', tbs, parts.signer); // ECDSA signatures come out DER-encoded, as X.509 wants
  return sequence(tbs, algorithm, bits(signature));
};

/** A certificate as PEM text. */
export const toPem = (der: Buffer): string =>
  `-----BEGIN CERTIFICATE-----\n${der
    .toString('base64')
    .replace(/(.{64})/g, '$1\n')
    .trimEnd()}\n-----END CERTIFICATE-----\n`;

/** The root: a CA that may sign leaves and nothing below them, valid for `days` from `now`. */
export const makeRootCertificate = (keys: KeyPair, now: Date, days: number): Buffer =>
  certificate({
    issuer: ROOT_NAME,
    subject: ROOT_NAME,
    subjectKey: keys.publicKey,
    signer: keys.privateKey,
    start: new Date(now.getTime() - BACKDATE_MS),
    end: new Date(now.getTime() + days * DAY_MS),
    extensions: [
      extension(OID.basicConstraints, sequence(boolean(true), smallInteger(0)), true),
      extension(OID.keyUsage, bits(Buffer.from([0x06]), 1), true), // keyCertSign, cRLSign
      extension(OID.subjectKeyId, octets(keyIdOf(keys.publicKey)), false),
    ],
  });

/**
 * A leaf for `names` (IPv4 addresses and DNS names), signed by `root`: a server certificate (serverAuth, no CA), valid for
 * `days` from `now` but never past `rootEnd`.
 */
export const makeLeafCertificate = (args: {
  readonly keys: KeyPair;
  readonly root: KeyPair;
  readonly names: readonly string[];
  readonly now: Date;
  readonly days: number;
  readonly rootEnd: Date;
}): Buffer =>
  certificate({
    issuer: ROOT_NAME,
    subject: args.names[0] ?? 'Onart',
    subjectKey: args.keys.publicKey,
    signer: args.root.privateKey,
    start: new Date(args.now.getTime() - BACKDATE_MS),
    // counted from the backdated start, so the whole span stays within `days` (a browser measures notBefore to notAfter)
    end: new Date(
      Math.min(args.now.getTime() - BACKDATE_MS + args.days * DAY_MS, args.rootEnd.getTime()),
    ),
    extensions: [
      extension(OID.basicConstraints, sequence(), true),
      extension(OID.keyUsage, bits(Buffer.from([0x80]), 7), true), // digitalSignature
      extension(OID.extendedKeyUsage, sequence(oid(OID.serverAuth)), false),
      extension(OID.subjectAltName, sequence(...args.names.map(generalName)), false),
      extension(OID.subjectKeyId, octets(keyIdOf(args.keys.publicKey)), false),
      extension(OID.authorityKeyId, sequence(implicit(0, keyIdOf(args.root.publicKey))), false),
    ],
  });
