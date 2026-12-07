/**
 * `update.status`, `update.check` and the `update` settings on a studio started on port 0 with its own data dir and a fake GitHub on
 * port 0: a newer release with both files stands in the status with its notes, an unreachable feed keeps the last good answer and is
 * no fault, a repository that is not there says so, and a key an older build stored is read past and dropped.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeGithubReleaseFeed } from '@onart/infra';
import { makeSampleImage, startFakeGithub } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { FakeGithub } from '@onart/infra/testing';

const REPO = 'owner/name';
const TOKEN = 'ghp_read_only_0123456789';
const RELEASE = {
  tag: 'v99.0.0',
  notes: 'Faster, and the notes are here',
  assets: ['Onart-Setup-99.0.0.exe', 'Onart-Setup-99.0.0.exe.sha256'],
};

let base: string;
const apps: StudioApp[] = [];
const fakes: FakeGithub[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-update-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/** A studio whose feed is a fake GitHub serving `release` of `REPO`, its repository pointed there as the user would. */
const start = async (
  options: Pick<Parameters<typeof startFakeGithub>[0], 'release' | 'earlier'> = {},
) => {
  const fake = await startFakeGithub({
    repo: REPO,
    release: options.release,
    earlier: options.earlier,
  });
  fakes.push(fake);
  writeFileSync(join(base, 'config.json'), JSON.stringify({ update: { repo: REPO } }));
  const app = createApp(await loadConfig({ dataDir: base, port: 0 }), {
    gpu: noGpu,
    update: { feed: makeGithubReleaseFeed({ base: fake.baseUrl }) },
  });
  apps.push(app);
  const studio = await app.start();
  return { fake, studio, lead: clientFor(studio.url) };
};

describe('update.status', () => {
  it('holds a newer release with its notes and files, found at start and again on a check, and says so in an event', async () => {
    const { fake, studio, lead } = await start({ release: RELEASE });

    await waitFor(
      async () => (await lead.update.status()).available !== null,
      'the check at start',
    );
    const status = await lead.update.check();

    expect(status.available).toMatchObject({
      version: '99.0.0',
      notes: RELEASE.notes,
      installer: { name: 'Onart-Setup-99.0.0.exe' },
      hash: { name: 'Onart-Setup-99.0.0.exe.sha256' },
    });
    expect(status).toMatchObject({ problem: null, repo: REPO, checking: false });
    expect(studio.events.readAfter(0).some((event) => event.type === 'update.status')).toBe(true);
    expect(fake.requests.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the last good answer and its time while the feed is unreachable, and answers the check as a status, not a fault', async () => {
    const { fake, lead } = await start({ release: RELEASE });
    const good = await lead.update.check();

    fake.setOffline(true);
    const offline = await lead.update.check();

    expect(good.available?.version).toBe('99.0.0');
    expect(offline.problem).toBe('offline');
    expect(offline.checkedAt).toBe(good.checkedAt);
    expect(offline.available).toEqual(good.available);
  });
});

/** A release of `tag` with its installer and the hash file of it, as GitHub serves them; `body` is the installer's bytes. */
const installable = (tag: string, body: string) => {
  const installer = `Onart-Setup-${tag.replace(/^v/, '')}.exe`;
  const hash = `${installer}.sha256`;
  return {
    tag,
    assets: [installer, hash],
    files: {
      [installer]: body,
      [hash]: `${createHash('sha256').update(body).digest('hex')}  ${installer}\n`,
    },
    installer,
  };
};

/** Presses «Оновити» on a studio whose feed holds `release` (and `earlier`), and answers once the act has handed the studio over. */
const applied = async (options: Parameters<typeof start>[0]) => {
  const { lead } = await start(options);
  await waitFor(async () => (await lead.update.status()).available !== null, 'the check at start');
  await lead.update.apply();
  await waitFor(
    async () => (await lead.update.status()).act.state === 'stopping',
    'the hand-over of the studio',
  );
  return lead;
};

/** The update record the act wrote. */
const recordOf = () =>
  JSON.parse(readFileSync(join(base, 'updates', 'update.json'), 'utf8')) as Record<string, unknown>;

describe('update.apply', () => {
  it('fetches the installer, checks its hash, copies the database and the config, records the update and hands the studio over', async () => {
    const newer = installable('v99.0.0', 'the installer of a newer version');
    const lead = await applied({ release: newer });

    expect((await lead.update.status()).act).toEqual({
      state: 'stopping',
      installer: newer.installer,
    });
    expect(readFileSync(join(base, 'updates', newer.installer), 'utf8')).toBe(
      'the installer of a newer version',
    );
    expect(
      readdirSync(join(base, 'backups')).some((name) => name.startsWith('studio-update-')),
    ).toBe(true);
    expect(recordOf()).toMatchObject({ to: '99.0.0', state: 'handed', installer: newer.installer });
  });

  it('takes no new work from the first byte of the copy: a submit, a helper call and a frame, an upload or a move put into the session are refused as updating', async () => {
    const lead = await applied({
      release: installable('v99.0.0', 'the installer of a newer version'),
    });
    const [sandbox] = await lead.projects.list();
    if (sandbox === undefined) throw new Error('no sandbox');
    const thread = await lead.threads.ensure({ projectId: sandbox.id, slug: 'late' });
    const session = await lead.anonymous.start();
    const photo = await makeSampleImage({ format: 'png', width: 32, height: 32, seed: 1 });

    const refusals = await Promise.all([
      refusalOf(
        lead.generate.submit({
          projectId: sandbox.id,
          threadId: thread.id,
          model: 'stub',
          mode: 'pattern',
          prompt: 'a fox',
          profile: 'sketch',
          aspect: '1:1',
          seeds: [1],
        }),
      ),
      refusalOf(lead.prompt.correct({ positive: 'a fox', projectId: sandbox.id })),
      refusalOf(
        lead.frames.import({
          projectId: session.projectId,
          files: [new File([new Uint8Array(photo)], 'a.png', { type: 'image/png' })],
        }),
      ),
      refusalOf(
        lead.assets.upload({
          projectId: session.projectId,
          file: new File([new Uint8Array(photo)], 'b.png', { type: 'image/png' }),
        }),
      ),
      refusalOf(lead.frames.move({ ids: ['frm_0123456789'], projectId: session.projectId })),
    ]);

    for (const refusal of refusals) {
      expect(refusal).toMatchObject({ code: 'CONFLICT', data: { reason: 'updating' } });
    }
    expect((await lead.queue.status()).queued).toBe(0);
  });

  it('keeps the running version’s own installer as the way back when its release stands on the feed, checked by its hash', async () => {
    const { version } = runtimeLayout();
    const own = installable(`v${version}`, 'the installer of the version that runs');
    const lead = await applied({
      release: installable('v99.0.0', 'the installer of a newer version'),
      earlier: [own],
    });

    expect((await lead.update.status()).act.state).toBe('stopping');
    expect(readFileSync(join(base, 'updates', own.installer), 'utf8')).toBe(
      'the installer of the version that runs',
    );
    expect(recordOf()).toMatchObject({ previous: own.installer });
  });

  it('goes on with no way back when the running version’s release is not on the feed', async () => {
    await applied({ release: installable('v99.0.0', 'the installer of a newer version') });

    expect(recordOf()).toMatchObject({ state: 'handed', previous: null });
  });

  it('goes on with no way back when the running version’s installer does not match its hash file, and keeps no file of it', async () => {
    const { version } = runtimeLayout();
    const own = installable(`v${version}`, 'the installer of the version that runs');
    const files = { ...own.files, [`${own.installer}.sha256`]: `${'0'.repeat(64)}  x\n` };
    await applied({
      release: installable('v99.0.0', 'the installer of a newer version'),
      earlier: [{ ...own, files }],
    });

    expect(recordOf()).toMatchObject({ previous: null });
    expect(readdirSync(join(base, 'updates'))).not.toContain(own.installer);
  });
});

describe('the update repository', () => {
  it('reads a repository that is not there as not found, and the release again once the repository is set right', async () => {
    const { studio, lead } = await start({ release: RELEASE });
    await lead.settings.set({ update: { repo: 'owner/other' } });
    await waitFor(async () => (await lead.update.status()).problem === 'not-found', 'not found');

    await lead.settings.set({ update: { repo: REPO } });
    await waitFor(async () => (await lead.update.status()).available !== null, 'the new source');

    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const refusal = await refusalOf(agent.settings.set({ update: { repo: 'owner/other' } }));
    expect(refusal.code).toBe('FORBIDDEN');
    expect((await agent.update.status()).available?.version).toBe('99.0.0');
  });

  it('forgets the repository when set to empty', async () => {
    const { lead } = await start({ release: RELEASE });

    const forgotten = await lead.settings.set({ update: { repo: '' } });

    expect(forgotten.update?.repo).not.toBe(REPO);
    const file = JSON.parse(readFileSync(join(base, 'config.json'), 'utf8')) as {
      update?: unknown;
    };
    expect(file.update).toBeUndefined();
  });

  it('loads a config an older build wrote with a key, shows none, and drops it from the file at the next write of any setting', async () => {
    const fake = await startFakeGithub({ repo: REPO, release: RELEASE });
    fakes.push(fake);
    writeFileSync(
      join(base, 'config.json'),
      JSON.stringify({ update: { repo: REPO, token: TOKEN }, history: { depth: 20 } }),
    );
    const app = createApp(await loadConfig({ dataDir: base, port: 0 }), {
      gpu: noGpu,
      update: { feed: makeGithubReleaseFeed({ base: fake.baseUrl }) },
    });
    apps.push(app);
    const studio = await app.start();
    const lead = clientFor(studio.url);

    await waitFor(
      async () => (await lead.update.status()).available !== null,
      'the check at start',
    );
    expect(JSON.stringify(await lead.settings.get())).not.toContain(TOKEN);
    expect(fake.requests.every((request) => request.headers.authorization === undefined)).toBe(
      true,
    );

    await lead.settings.set({ history: { depth: 21 } });

    const file = JSON.parse(readFileSync(join(base, 'config.json'), 'utf8')) as {
      update?: unknown;
    };
    expect(file.update).toEqual({ repo: REPO });
  });
});
