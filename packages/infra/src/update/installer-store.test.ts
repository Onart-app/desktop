import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { newerRelease } from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeDirectActFiles } from '../models/direct-act-files.ts';
import { makeGithubReleaseFeed } from './github-releases.ts';
import { makeInstallerStore } from './installer-store.ts';
import { startFakeGithub } from './testing/fake-github-server.ts';

import type { FakeGithub } from './testing/fake-github-server.ts';
import type { UpdateRelease } from '@onart/contracts';

const REPO = 'owner/name';
const BODY = 'the installer bytes '.repeat(2000);

let folder: string;
let fake: FakeGithub | undefined;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'installer-store-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The store with the downloader's retries cut to one try, so a failure answers at once. */
const storeOf = () =>
  makeInstallerStore({ folder, files: makeDirectActFiles({ maxAttempts: 1, retryBaseMs: 1 }) });

/** The release a fake GitHub serves with the installer `BODY`, whose digest it states as `digest` (`null`: none), as the studio's check reads it. */
const released = async (version: string, digest?: string | null): Promise<UpdateRelease> => {
  const installer = `Onart-Setup-${version}.exe`;
  fake = await startFakeGithub({
    repo: REPO,
    release: {
      tag: `v${version}`,
      assets: [installer, `${installer}.sha256`],
      files: { [installer]: BODY, [`${installer}.sha256`]: `${sha256(BODY)}  ${installer}\n` },
      ...(digest === undefined ? {} : { digests: { [installer]: digest } }),
    },
  });
  const answer = await makeGithubReleaseFeed({ base: fake.baseUrl }).latest({ repo: REPO });
  if (answer.kind !== 'release') throw new Error('the fake served no release');
  const release = newerRelease('0.1.0', answer.release);
  if (release === undefined) throw new Error('the release does not count');
  return release;
};

describe('makeInstallerStore', () => {
  it('fetches the installer alone as the release asks for bytes, tells the progress, and accepts the file the release’s digest names', async () => {
    const release = await released('0.2.0');
    const store = storeOf();
    const told: number[] = [];

    const name = await store.download(
      release,
      (received) => told.push(received),
      new AbortController().signal,
      false,
    );
    await store.verify(release, new AbortController().signal);

    expect(name).toBe('Onart-Setup-0.2.0.exe');
    expect(told.at(-1)).toBe(BODY.length);
    expect(readdirSync(folder)).toEqual(['Onart-Setup-0.2.0.exe']);
    const assets = fake?.requests.filter((request) => request.url.startsWith('/assets/')) ?? [];
    expect(assets).toHaveLength(1);
    expect(assets[0]?.headers.accept).toBe('application/octet-stream');
    expect(assets[0]?.headers['user-agent']).toBeTruthy();
  });

  it('stops at an installer whose hash differs from the release’s, says so, and leaves no file of it', async () => {
    const release = await released('0.2.0', sha256('another file'));

    await expect(
      storeOf().download(release, () => undefined, new AbortController().signal, false),
    ).rejects.toMatchObject({ details: { reason: 'hash-differs' } });
    expect(readdirSync(folder)).toEqual([]);
  });

  it('fails hash-missing, with nothing fetched, for a release that states no digest for its installer', async () => {
    const release = await released('0.2.0', null);

    await expect(
      storeOf().download(release, () => undefined, new AbortController().signal, false),
    ).rejects.toMatchObject({ details: { reason: 'hash-missing' } });
    expect(fake?.requests.some((request) => request.url.startsWith('/assets/'))).toBe(false);
    expect(readdirSync(folder)).toEqual([]);
  });

  it('removes a whole installer that no longer matches the release’s digest when it is verified', async () => {
    const release = await released('0.2.0');
    const store = storeOf();
    await store.download(release, () => undefined, new AbortController().signal, false);
    writeFileSync(join(folder, 'Onart-Setup-0.2.0.exe'), 'tampered with after the download');

    await expect(store.verify(release, new AbortController().signal)).rejects.toMatchObject({
      details: { reason: 'hash-differs' },
    });
    expect(existsSync(join(folder, 'Onart-Setup-0.2.0.exe'))).toBe(false);
  });

  it('does not fetch again a whole installer that already is the release’s own', async () => {
    const release = await released('0.2.0');
    writeFileSync(join(folder, 'Onart-Setup-0.2.0.exe'), BODY);

    await storeOf().download(release, () => undefined, new AbortController().signal, false);

    expect(fake?.requests.some((request) => request.url.startsWith('/assets/'))).toBe(false);
  });

  it('refuses an address that is neither https nor this PC’s, and leaves no part behind', async () => {
    const release = await released('0.2.0');
    const remote = {
      ...release,
      installer: { ...release.installer, url: 'http://example.com/a.exe' },
    };

    await expect(
      storeOf().download(remote, () => undefined, new AbortController().signal, false),
    ).rejects.toMatchObject({ details: { reason: 'download-failed' } });
    expect(readdirSync(folder)).toEqual([]);
  });

  it('keeps the previous installer through a download, and removes the rest only when told which to keep', async () => {
    writeFileSync(join(folder, 'Onart-Setup-0.1.0.exe'), 'previous');
    writeFileSync(join(folder, 'Onart-Setup-0.0.9.exe'), 'older');
    writeFileSync(join(folder, 'update.json'), '{}');
    const release = await released('0.2.0');
    const store = storeOf();

    await store.download(release, () => undefined, new AbortController().signal, false);
    expect(readdirSync(folder)).toContain('Onart-Setup-0.1.0.exe');
    expect(readdirSync(folder)).toContain('Onart-Setup-0.0.9.exe');

    await store.prune(['Onart-Setup-0.2.0.exe', 'Onart-Setup-0.1.0.exe']);
    expect(readdirSync(folder).sort()).toEqual([
      'Onart-Setup-0.1.0.exe',
      'Onart-Setup-0.2.0.exe',
      'update.json',
    ]);
  });
});
