import { afterEach, describe, expect, it } from 'vitest';

import { makeGithubReleaseFeed } from './github-releases.ts';
import { startFakeGithub } from './testing/fake-github-server.ts';

import type { FakeGithub } from './testing/fake-github-server.ts';

const RELEASE = {
  tag: 'v0.2.0',
  notes: 'What is new',
  assets: ['Onart-Setup-0.2.0.exe', 'Onart-Setup-0.2.0.exe.sha256'],
};

/** The only headers a check may carry: what HTTP and GitHub need, and nothing that names this PC or carries a credential. */
const ALLOWED_HEADERS = new Set([
  'host',
  'connection',
  'accept',
  'accept-language',
  'accept-encoding',
  'sec-fetch-mode',
  'user-agent',
  'x-github-api-version',
]);

let fake: FakeGithub | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

describe('makeGithubReleaseFeed', () => {
  it('reads the latest release with its notes and files, sending only its own request', async () => {
    fake = await startFakeGithub({ repo: 'owner/name', release: RELEASE });
    const feed = makeGithubReleaseFeed({ base: fake.baseUrl });
    const answer = await feed.latest({ repo: 'owner/name' });
    expect(answer.kind).toBe('release');
    if (answer.kind === 'release') {
      expect(answer.release.tag).toBe('v0.2.0');
      expect(answer.release.notes).toBe('What is new');
      expect(answer.release.assets.map((asset) => asset.name)).toEqual(RELEASE.assets);
    }
    expect(fake.requests).toHaveLength(1);
    const [request] = fake.requests;
    expect(request?.method).toBe('GET');
    expect(request?.url).toBe('/repos/owner/name/releases/latest');
    const extra = Object.keys(request?.headers ?? {}).filter((name) => !ALLOWED_HEADERS.has(name));
    expect(extra).toEqual([]);
    expect(request?.headers.authorization).toBeUndefined();
  });

  it('reads the release of a tag, the running version’s own, and a tag with no release as not found', async () => {
    fake = await startFakeGithub({
      repo: 'owner/name',
      release: RELEASE,
      earlier: [
        { tag: 'v0.1.0', assets: ['Onart-Setup-0.1.0.exe', 'Onart-Setup-0.1.0.exe.sha256'] },
      ],
    });
    const feed = makeGithubReleaseFeed({ base: fake.baseUrl });

    const own = await feed.byTag({ repo: 'owner/name', tag: 'v0.1.0' });
    expect(own.kind === 'release' && own.release.tag).toBe('v0.1.0');
    expect((await feed.byTag({ repo: 'owner/name', tag: 'v0.0.1' })).kind).toBe('not-found');
    expect(fake.requests.map((request) => request.url)).toEqual([
      '/repos/owner/name/releases/tags/v0.1.0',
      '/repos/owner/name/releases/tags/v0.0.1',
    ]);
  });

  it('reads a repository or a release that is not there as not found', async () => {
    fake = await startFakeGithub({ repo: 'owner/name', release: RELEASE });
    const feed = makeGithubReleaseFeed({ base: fake.baseUrl });
    expect((await feed.latest({ repo: 'owner/other' })).kind).toBe('not-found');
    fake.setRelease(undefined);
    expect((await feed.latest({ repo: 'owner/name' })).kind).toBe('not-found');
  });

  it('reads the anonymous limit (403, 429) as unreachable, so the last good answer stays', async () => {
    for (const status of [403, 429]) {
      fake = await startFakeGithub({ repo: 'owner/name', release: RELEASE, limitedWith: status });
      const feed = makeGithubReleaseFeed({ base: fake.baseUrl });
      expect((await feed.latest({ repo: 'owner/name' })).kind).toBe('unreachable');
      await fake.close();
      fake = undefined;
    }
  });

  it('follows the redirect of a repository that moved', async () => {
    const target = await startFakeGithub({ repo: 'owner/name', release: RELEASE });
    try {
      fake = await startFakeGithub({
        repo: 'owner/old',
        movedTo: `${target.baseUrl}/repos/owner/name/releases/latest`,
      });
      const feed = makeGithubReleaseFeed({ base: fake.baseUrl });

      expect((await feed.latest({ repo: 'owner/old' })).kind).toBe('release');
      expect(target.requests).toHaveLength(1);
    } finally {
      await target.close();
    }
  });

  it('answers unreachable, never a rejection, when the server does not answer', async () => {
    fake = await startFakeGithub({ repo: 'owner/name', release: RELEASE });
    fake.setOffline(true);
    const feed = makeGithubReleaseFeed({ base: fake.baseUrl });
    expect((await feed.latest({ repo: 'owner/name' })).kind).toBe('unreachable');
  });
});
