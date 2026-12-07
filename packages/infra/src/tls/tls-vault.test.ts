import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { windowsKeyRights } from './key-rights.ts';
import { makeTlsVault } from './tls-vault.ts';

import type { TlsLeaf } from '@onart/core';
import type { AddressInfo } from 'node:net';

const NOW = new Date('2026-11-14T10:00:00.000Z');
const NAMES = ['127.0.0.1', 'onart.local'];

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'tls-vault-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** What an https client sees of a server that presents `leaf`: the answer, or the error that stopped it. */
const fetchFrom = async (leaf: TlsLeaf, ca: string | undefined): Promise<string> => {
  const server = createServer({ key: leaf.keyPem, cert: leaf.certPem }, (_req, res) => {
    res.end('hello');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    return await new Promise<string>((resolve) => {
      const call = request({ host: '127.0.0.1', port, path: '/', ca, agent: false }, (res) => {
        res.setEncoding('utf8');
        let body = '';
        res.on('data', (chunk: string) => {
          body += chunk;
        });
        res.on('end', () => {
          resolve(body);
        });
      });
      call.on('error', (error: NodeJS.ErrnoException) => {
        resolve(error.code ?? error.message);
      });
      call.end();
    });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
};

describe('the studio’s certificate vault', () => {
  it('makes a leaf a TLS client trusts through the root alone, for the address it names', async () => {
    const vault = makeTlsVault(folder);
    const root = await vault.makeRoot(NOW, 3650);
    const leaf = await vault.makeLeaf(NAMES, NOW, 398);
    expect(await fetchFrom(leaf, root.certPem)).toBe('hello');
    // the same server with no root installed on the client is refused: the root is the only trust
    expect(await fetchFrom(leaf, undefined)).toMatch(/UNABLE_TO_VERIFY|SELF_SIGNED|CERT/);
    expect(leaf.names).toEqual(['127.0.0.1', 'onart.local']);
  });

  it('refuses a name the leaf does not carry', async () => {
    const vault = makeTlsVault(folder);
    const root = await vault.makeRoot(NOW, 3650);
    const leaf = await vault.makeLeaf(['192.168.1.20'], NOW, 398);
    expect(await fetchFrom(leaf, root.certPem)).toMatch(/ERR_TLS_CERT_ALTNAME_INVALID/);
  });

  it('keeps the root and the leaf across a restart, and ends a leaf with its root', async () => {
    const first = makeTlsVault(folder);
    const root = await first.makeRoot(NOW, 3650);
    const leaf = await first.makeLeaf(NAMES, NOW, 398);
    const second = makeTlsVault(folder);
    expect((await second.readRoot())?.fingerprint).toBe(root.fingerprint);
    expect((await second.readLeaf())?.names).toEqual(leaf.names);
    await second.makeRoot(NOW, 3650);
    expect(await second.readLeaf()).toBeUndefined();
  });

  it('never lets a leaf outlive its root, and gives out the root’s certificate only', async () => {
    const vault = makeTlsVault(folder);
    const root = await vault.makeRoot(NOW, 100);
    const leaf = await vault.makeLeaf(NAMES, NOW, 398);
    expect(leaf.notAfter.getTime()).toBeLessThanOrEqual(root.notAfter.getTime());
    expect(Object.keys(root).sort()).toEqual(['certPem', 'fingerprint', 'notAfter']);
    expect(root.certPem).not.toContain('PRIVATE');
    expect(readFileSync(join(folder, 'root.key'), 'utf8')).toContain('PRIVATE KEY');
  });

  it('keeps a key whose rights cannot be set out of the folder, so no key is ever readable by others', async () => {
    const refusing = {
      restrict: () => Promise.reject(new Error('no rights')),
      isRestricted: () => Promise.resolve(false),
    };
    await expect(makeTlsVault(folder, refusing).makeRoot(NOW, 3650)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    expect(existsSync(join(folder, 'root.key'))).toBe(false);
    expect(existsSync(join(folder, 'root.crt'))).toBe(false);
  });

  it('refuses to sign with a stored key that others can read when its rights cannot be set', async () => {
    await makeTlsVault(folder).makeRoot(NOW, 3650);
    const open = {
      restrict: () => Promise.reject(new Error('no rights')),
      isRestricted: () => Promise.resolve(false),
    };
    await expect(makeTlsVault(folder, open).makeLeaf(NAMES, NOW, 398)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it.runIf(process.platform === 'win32')(
    'grants root.key to the running Windows user alone when it is written, and again at the next start when it was widened',
    async () => {
      const key = join(folder, 'root.key');
      await makeTlsVault(folder).makeRoot(NOW, 3650);
      expect(await windowsKeyRights.isRestricted(key)).toBe(true);

      // the folder's own rights come back, and a right of the file's own for every user, which dropping inheritance keeps
      execFileSync('icacls', [key, '/reset'], { windowsHide: true });
      execFileSync('icacls', [key, '/grant', '*S-1-5-32-545:R'], { windowsHide: true });
      expect(await windowsKeyRights.isRestricted(key)).toBe(false);

      await makeTlsVault(folder).makeLeaf(NAMES, NOW, 398);
      expect(await windowsKeyRights.isRestricted(key)).toBe(true);
    },
  );
});
