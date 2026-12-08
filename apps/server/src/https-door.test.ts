import { X509Certificate } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeTlsIdentity } from '@onart/core';
import { makeTlsVault, systemClock } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { leafNames } from './https-door.ts';
import { ownIpv4Addresses } from './network-addresses.ts';

import type { InterfaceMap } from './network-addresses.ts';

const HOME = '192.168.1.178';
const TAILNET = '100.64.0.1';

const wifi = { address: HOME, family: 'IPv4', internal: false } as const;
const tailscale = { address: TAILNET, family: 'IPv4', internal: false } as const;
const loopback = { address: '127.0.0.1', family: 'IPv4', internal: true } as const;

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'https-door-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** The leaf the https door asks the identity for, over a fake list of this PC's interfaces. */
const asked = (interfaces: InterfaceMap, hostName = 'STUDIO-PC'): string[] =>
  leafNames(
    ownIpv4Addresses(() => interfaces),
    hostName,
    null,
  );

describe('the names the https door’s leaf carries', () => {
  it('names the home and the tailnet address, the PC’s name and localhost', async () => {
    const identity = makeTlsIdentity({ vault: makeTlsVault(folder), clock: systemClock });
    const leaf = await identity.leaf(
      asked({ 'Wi-Fi': [wifi], Tailscale: [tailscale], Loopback: [loopback] }),
    );
    const cert = new X509Certificate(leaf.certPem);
    for (const address of [HOME, TAILNET, '127.0.0.1']) {
      expect(cert.checkIP(address)).toBe(address);
    }
    for (const name of ['studio-pc', 'localhost', 'onart.local']) {
      expect(cert.checkHost(name)).toBe(name);
    }
  });

  it('issues a new leaf under the same root when the PC gains an address, and leaves the root alone otherwise', async () => {
    const identity = makeTlsIdentity({ vault: makeTlsVault(folder), clock: systemClock });
    const before = await identity.leaf(asked({ 'Wi-Fi': [wifi] }));
    expect(await identity.leaf(asked({ 'Wi-Fi': [wifi] }))).toBe(before);
    const gained = { address: '10.0.0.7', family: 'IPv4', internal: false } as const;
    const after = await identity.leaf(asked({ 'Wi-Fi': [wifi], Ethernet: [gained] }));
    expect(after.certPem).not.toBe(before.certPem);
    expect(after.names).toContain('10.0.0.7');
    const root = new X509Certificate((await identity.root()).certPem);
    expect(new X509Certificate(before.certPem).verify(root.publicKey)).toBe(true);
    expect(new X509Certificate(after.certPem).verify(root.publicKey)).toBe(true);
  });

  it('leaves out a host name a certificate cannot hold', () => {
    const names = leafNames([HOME], 'Studio_PC', 'onart-2.local');
    expect(names).toEqual([HOME, 'localhost', '127.0.0.1', 'onart.local', 'onart-2.local']);
  });
});
