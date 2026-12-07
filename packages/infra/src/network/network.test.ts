import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeNetworkRecordFile } from './network-record-file.ts';
import { makeWindowsNetworkProbe, parseNetworkIdentity } from './windows-network.ts';

describe('the Windows network probe', () => {
  it('reads the profile and the gateway, one spelling of the address', async () => {
    expect(parseNetworkIdentity('{"name":"Home Wi-Fi","gateway":"AA-BB-CC-DD-EE-01"}')).toEqual({
      name: 'Home Wi-Fi',
      gateway: 'aa-bb-cc-dd-ee-01',
    });
    expect(parseNetworkIdentity('{"name":"Home","gateway":"AA:BB:CC:DD:EE:01"}')).toEqual({
      name: 'Home',
      gateway: 'aa-bb-cc-dd-ee-01',
    });
    const name = "Кав'ярня"; // a profile name with letters and an apostrophe, as data
    const probe = makeWindowsNetworkProbe(() =>
      Promise.resolve(JSON.stringify({ name, gateway: 'aa-bb-cc-dd-ee-02' })),
    );
    expect(await probe.identify()).toEqual({ name, gateway: 'aa-bb-cc-dd-ee-02' });
  });

  it('finds no network when PowerShell printed nothing or the gateway has no hardware address', () => {
    expect(parseNetworkIdentity('')).toBeUndefined();
    expect(parseNetworkIdentity('{"name":"Home","gateway":"00-00-00-00-00-00"}')).toBeUndefined();
    expect(parseNetworkIdentity('{"name":"Home","gateway":""}')).toBeUndefined();
  });
});

describe('the networks record file', () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'networks-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('keeps what was written, and reads no record from no file and an empty one from a foreign file', async () => {
    const file = join(folder, 'networks.json');
    const store = makeNetworkRecordFile(file);
    expect(await store.read()).toBeUndefined();

    const record = {
      known: [{ name: 'Home', gateway: 'aa-bb-cc-dd-ee-01' }],
      notice: {
        reason: 'unknown-network' as const,
        network: 'Cafe',
        at: '2026-11-06T10:00:00.000Z',
      },
    };
    await store.write(record);
    expect(await store.read()).toEqual(record);

    writeFileSync(file, '{"known": "no"}');
    expect(await store.read()).toEqual({ known: [] });
  });
});
