import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { devUvExe, UV_PIN } from '../../packages/infra/src/engine/install/pins.ts';

import { devUvPlan, fetchDevUv } from './fetch.ts';

import type { DevUvPorts } from './fetch.ts';
import type { UvPin } from '../../packages/infra/src/engine/install/pins.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dev-uv-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const ZIP = Buffer.from('a zip of uv');
const pin: UvPin = {
  ...UV_PIN,
  zip: {
    url: 'https://example.invalid/uv.zip',
    sha256: createHash('sha256').update(ZIP).digest('hex'),
    size: ZIP.length,
  },
};

/** Ports over no network: the fetcher serves `bytes`, unpacking writes an exe that says `says`. */
const fakePorts = (
  bytes: Buffer,
  says = `uv ${pin.version} (abc)`,
): DevUvPorts & { asked: number } => {
  const ports = {
    asked: 0,
    fetcher: ((): Promise<Response> => {
      ports.asked += 1;
      return Promise.resolve(new Response(bytes));
    }) as typeof fetch,
    unpack: (_zip: string, dir: string) => {
      writeFileSync(join(dir, 'uv.exe'), 'exe');
    },
    versionOf: () => says,
  };
  return ports;
};

describe('the pinned uv for the repo', () => {
  it('lives where the runtime layout looks for it', () => {
    expect(devUvPlan(root, pin).exe).toBe(devUvExe(root, pin.version));
  });

  it('keeps the zip that hashes to the pin, unpacks it and asks the network once', async () => {
    const plan = devUvPlan(root, pin);
    const ports = fakePorts(ZIP);
    expect(await fetchDevUv(plan, ports, pin)).toBe('fetched');
    expect(existsSync(plan.exe)).toBe(true);
    // a good copy is there now: a second run fetches nothing
    expect(await fetchDevUv(plan, ports, pin)).toBe('present');
    expect(ports.asked).toBe(1);
  });

  it('refuses bytes whose hash is not the pin and keeps nothing of them', async () => {
    const plan = devUvPlan(root, pin);
    await expect(fetchDevUv(plan, fakePorts(Buffer.from('another zip')), pin)).rejects.toThrow(
      /sha256/,
    );
    expect(existsSync(plan.zip)).toBe(false);
    expect(existsSync(plan.exe)).toBe(false);
  });

  it('removes an unpacked uv that says another version', async () => {
    const plan = devUvPlan(root, pin);
    await expect(fetchDevUv(plan, fakePorts(ZIP, 'uv 0.11.23'), pin)).rejects.toThrow(
      /does not say/,
    );
    expect(existsSync(plan.exe)).toBe(false);
  });
});
