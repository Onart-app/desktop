import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  HISTORY_DEPTH,
  PC_ONLY_PROCEDURES,
  RIGHT_OFF_REASON,
  SubmitResultSchema,
  SPA_CLIENT_NAME,
} from '@onart/contracts';
import { isDefinedError, ORPCError, safe } from '@orpc/client';
import { describe, expect, it } from 'vitest';

import { phoneFetch } from './testing/phone-client.ts';
import {
  clientAs,
  listedUnderRights,
  restrictedCalls,
  TAILNET,
  usePhoneWorld,
  USER,
} from './testing/phone-kit.ts';
import { refusalOf } from './testing/refusal.ts';

import { waitFor } from '@onart/contracts/testing';

import type { Client } from './testing/studio-world.ts';

const world = usePhoneWorld();
const startStudio = () => world.startStudio();

/** The HTTP status of `GET /health` as seen from `host`. */
const healthStatus = async (port: number, host: string): Promise<number> =>
  (
    await phoneFetch(
      port,
      host,
    )(new Request(`http://${host}/health`, { headers: { [CLIENT_HEADER]: SPA_CLIENT_NAME } }))
  ).status;

describe('live allowed hosts', () => {
  it('answers a tailnet host from the next request after settings.set, with no restart', async () => {
    const { local, port } = await startStudio();
    const phone = clientAs(port, TAILNET);

    expect(await healthStatus(port, TAILNET)).toBe(400);

    const saved = await local.settings.set({
      network: { allowedHosts: [` ${TAILNET.toUpperCase()} `] },
    });
    expect(saved.network).toEqual({ allowedHosts: [TAILNET], lan: false, port: 9240 });
    expect(await healthStatus(port, TAILNET)).toBe(200);
    expect((await phone.settings.get()).network).toEqual({
      allowedHosts: [TAILNET],
      lan: false,
      port: 9240,
    });

    const stored = JSON.parse(readFileSync(join(world.dataDir, 'config.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(stored.allowedHosts).toEqual([TAILNET]);
  });

  it('stops answering a host that settings.set removes, and refuses a bad one', async () => {
    const { local, port } = await startStudio();
    await local.settings.set({ network: { allowedHosts: [TAILNET] } });
    expect(await healthStatus(port, TAILNET)).toBe(200);

    expect(
      (await refusalOf(local.settings.set({ network: { allowedHosts: ['https://x.example/'] } })))
        .code,
    ).toBe('INVALID_INPUT');
    expect(await healthStatus(port, TAILNET)).toBe(200);

    await local.settings.set({ network: { allowedHosts: [] } });
    expect(await healthStatus(port, TAILNET)).toBe(400);
    expect((await safe(local.system.health())).error).toBeNull();
  });
});

describe('the remote guard', () => {
  it('refuses every procedure held from another device with FORBIDDEN while its right is off, and changes nothing', async () => {
    const { local, port } = await startStudio();
    await local.settings.set({ network: { allowedHosts: [TAILNET] } });
    const phone = clientAs(port, TAILNET);
    const calls = restrictedCalls(phone);
    const installed = await local.environment.status();

    expect(Object.keys(calls).sort()).toEqual([...PC_ONLY_PROCEDURES, ...listedUnderRights].sort());
    for (const [name, call] of Object.entries(calls)) {
      const refusal = await refusalOf(call());
      expect(refusal.code, name).toBe('FORBIDDEN');
      expect(refusal.data.reason, name).toBe(
        listedUnderRights.includes(name) ? RIGHT_OFF_REASON : undefined,
      );
    }

    expect(world.events).toEqual({ shutdown: 0, opened: [], revealed: [] });
    expect((await local.settings.get()).network.allowedHosts).toEqual([TAILNET]);
    expect((await local.settings.get()).history).toEqual({ depth: HISTORY_DEPTH.default });
    expect(await local.environment.status()).toEqual(installed);
    expect((await safe(local.system.health())).error).toBeNull();
  });

  it('lets a tailnet host rename a project and refuses its delete, leaving the project and its files', async () => {
    const { local, port } = await startStudio();
    await local.settings.set({ network: { allowedHosts: [TAILNET] } });
    const phone = clientAs(port, TAILNET);
    const root = join(world.dataDir, 'gallery', 'phone-made');
    const made = await local.projects.add({ slug: 'phone-made', outputRoot: root });
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'keep.txt'), 'mine');

    expect((await refusalOf(phone.projects.delete({ id: made.id }))).code).toBe('FORBIDDEN');
    // a folder of the PC is for the PC to name; the studio makes the root of a project a device adds
    expect(
      (await refusalOf(phone.projects.add({ slug: 'phone-root', outputRoot: root }))).code,
    ).toBe('FORBIDDEN');
    const added = await phone.projects.add({ slug: 'phone-added' });
    expect(added.slug).toBe('phone-added');
    const renamed = await phone.projects.rename({ id: made.id, name: 'From the phone' });

    expect(renamed).toEqual({ ...made, name: 'From the phone' });
    expect((await phone.projects.pin({ id: made.id, pinned: true })).pinnedAt).toBeDefined();
    expect((await local.projects.list()).map((project) => project.name)).toContain(
      'From the phone',
    );
    expect(readFileSync(join(root, 'keep.txt'), 'utf8')).toBe('mine');
  });

  it('answers 403 over the wire, names the procedure, and logs the Tailscale user', async () => {
    const { studio, local, port } = await startStudio();
    await local.settings.set({ network: { allowedHosts: [TAILNET] } });

    const { error } = await safe(clientAs(port, TAILNET).system.shutdown());
    expect(isDefinedError(error) && error.status).toBe(403);
    expect(isDefinedError(error) && error.message).toContain('system.shutdown');

    // the log names the Tailscale user of the refused call
    await safe(clientAs(port, TAILNET, USER).system.shutdown());
    const lines = readFileSync(studio.logFile, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toContainEqual(
      expect.objectContaining({ module: 'http', procedure: 'system.shutdown', user: USER }),
    );
  });

  it('lets a tailnet host read and generate', async () => {
    const { local, port } = await startStudio();
    await local.settings.set({ network: { allowedHosts: [TAILNET] } });
    const phone = clientAs(port, TAILNET);

    const [project] = await phone.projects.list();
    if (project === undefined) {
      throw new Error('no sandbox project');
    }
    expect(await phone.queue.status()).toMatchObject({ paused: false });
    expect(await phone.models.list()).not.toHaveLength(0);
    expect(await phone.models.downloads()).toEqual({ downloads: [] });
    expect((await phone.settings.get()).llm.apiKeySet).toBe(false);
    expect((await phone.system.status()).engine).toBeDefined();
    expect((await safe(phone.environment.status())).error).toBeNull();

    const thread = await phone.threads.ensure({ projectId: project.id, slug: 'from-phone' });
    const submitted = SubmitResultSchema.parse(
      await phone.generate.submit({
        projectId: project.id,
        threadId: thread.id,
        prompt: 'a yellow coin',
        model: 'stub',
        mode: 'pattern',
      }),
    );
    await waitFor(async () => {
      const jobs = await phone.jobs.list({ turnId: submitted.turnId });
      return jobs.length === 1 && jobs.every((job) => job.state === 'done');
    }, 'the phone’s frame to be made');
    const { items } = await phone.frames.list({ turnId: submitted.turnId });
    expect(items).toHaveLength(1);
    expect(
      (await safe(phone.frames.vote({ ids: items.map((frame) => frame.id), vote: 'like' }))).error,
    ).toBeNull();
  });

  it('leaves loopback unchanged: 127.0.0.1 and localhost reach every PC-only procedure', async () => {
    const { local, port } = await startStudio();
    const names = (client: Client) => ({
      free: () => client.system.free(),
      cancel: () => client.environment.cancel(),
      cancelDownload: () => client.models.cancelDownload(),
      openFolder: () => client.loras.openFolder(),
      reveal: () => client.frames.reveal({ id: 'frm_0123456789' }),
    });

    for (const client of [
      local,
      clientAs(port, `localhost:${String(port)}`),
      clientAs(port, `127.0.0.1:${String(port)}`),
    ]) {
      for (const [name, call] of Object.entries(names(client))) {
        const outcome: Promise<unknown> = call();
        const { error } = await safe(outcome);
        expect(error instanceof ORPCError ? error.code : undefined, name).not.toBe('FORBIDDEN');
        expect(error === null || error instanceof ORPCError, name).toBe(true);
      }
    }
    expect(world.events.opened).toHaveLength(3);
    await local.settings.set({ network: { allowedHosts: [TAILNET] } });
    expect((await local.settings.get()).network.allowedHosts).toEqual([TAILNET]);
  });
});
