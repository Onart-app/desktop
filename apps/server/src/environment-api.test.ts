/**
 * `environment.status | install | sync | cancel` on a studio started on port 0 with
 * its own data dir and an engine home in a sandbox under the temp dir. The installer runs for
 * real, but over the fake machine of infra's tests: no git, uv, Python or torch ever starts, and
 * `engines/comfy` (the user's live engine) is never read for an install.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';
import { HARDWARE_CLASSES, fakeHardwareProbe } from '@onart/core/testing';
import { makeSandbox } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@onart/contracts/testing';

import { startEnvironmentStudio, stateOf } from './testing/environment-studio.ts';
import { refusalOf } from './testing/refusal.ts';
import { eventsOf } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { HardwareDoor } from './hardware.ts';
import type {
  EnvironmentClient as Client,
  EnvironmentStudioOptions,
} from './testing/environment-studio.ts';
import type { EnvironmentStatus } from '@onart/contracts';
import type { Sandbox } from '@onart/infra/testing';
let dataDir: string;
let box: Sandbox;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-environment-'));
  box = makeSandbox();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await box.cleanup();
});

const startStudio = (options: EnvironmentStudioOptions = {}) =>
  startEnvironmentStudio({ dataDir, box, apps }, options);

const NOT_INSTALLED_NOTE = 'not installed';

describe('environment: install without a restart', () => {
  it('goes from "not installed" through the steps to "installed" and swaps the engine in', async () => {
    const { client, machine, published, studio } = await startStudio();
    // the engine's real folder rides on every status
    expect(await client.environment.status()).toEqual({
      state: 'not-installed',
      home: resolve(box.home),
      llama: { state: 'not-supplied' },
    });
    const before = await client.system.status();
    expect(before.engine.message).toContain(NOT_INSTALLED_NOTE);

    const started = await client.environment.install();
    expect(started.state).toBe('installing');
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );

    const status = await client.environment.status();
    expect(status).toMatchObject({
      state: 'installed',
      version: expect.stringMatching(/^v/) as string,
    });
    // The same studio now shows the installed engine: the stand-in's message is gone.
    const after = await client.system.status();
    expect(after.engine).toMatchObject({ kind: 'comfy', state: 'stopped' });
    expect(after.engine.message).toBeUndefined();
    expect(machine.calls.map((call) => call.key)).toContain('uv pip sync');
    expect(existsSync(join(box.home, 'install.json'))).toBe(true);
    expect(existsSync(join(box.home, 'install.lock'))).toBe(false);

    // The event store carries the steps (not the uv lines), then the end state, and the engine swap.
    const steps = published().flatMap((one) => (one.state === 'installing' ? [one.step] : []));
    expect(steps).toContain('checkout');
    expect(steps).toContain('packages');
    expect(steps.at(-1)).toBe('record');
    expect(published().at(-1)).toEqual(status);
    // events carry the folder too, or the SPA's cache would lose it at the first step
    expect(published().every((one) => one.home === resolve(box.home))).toBe(true);
    expect(status).toMatchObject({ home: resolve(box.home) });
    const engineEvents = studio.events
      .readAfter(0)
      .flatMap((event) => (event.type === 'engine.status' ? [event.data] : []));
    expect(engineEvents.at(-1)?.message).toBeUndefined();
    expect(engineEvents.some((one) => one.message?.includes('installed or updated') === true)).toBe(
      true,
    );
  });
});

describe('environment: the engine’s files on the download chain', () => {
  it('fetches ComfyUI’s archive and each node pack as rows of the engine, and unpacks the files the chain delivered', async () => {
    const { client, studio } = await startStudio();

    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );

    const rows = eventsOf(studio, 'engine.download').flatMap((event) =>
      event.type === 'engine.download' && event.data.state === 'downloaded'
        ? [event.data.label]
        : [],
    );
    expect(rows).toEqual(
      expect.arrayContaining([{ what: 'comfy' }, { what: 'nodes', name: 'ComfyUI-GGUF' }]),
    );
    expect(readFileSync(join(box.home, 'ComfyUI', 'main.py'), 'utf8')).toBe('# comfy\n');
    expect(readFileSync(join(box.home, 'custom_nodes', 'ComfyUI-GGUF', 'LICENSE'), 'utf8')).toBe(
      'Apache-2.0\n',
    );
    expect((await client.models.downloads()).downloads).toEqual([]);
  });
});

describe('environment: an engine deleted by hand', () => {
  it('reads "not installed" again, and the install is offered and runs', async () => {
    const { client, machine } = await startStudio();
    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );

    rmSync(join(box.home, '.venv'), { recursive: true, force: true });
    expect(await client.environment.status()).toEqual({
      state: 'not-installed',
      home: resolve(box.home),
      llama: { state: 'not-supplied' },
    });

    const venvs = (): number => machine.calls.filter((call) => call.key === 'uv venv').length;
    expect(venvs()).toBe(1);
    expect((await client.environment.install()).state).toBe('installing');
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed again',
    );
    expect(venvs()).toBe(2);
  });
});

describe('environment: llama-server beside ComfyUI', () => {
  it('says the exe there with the build it prints and that the app ships a newer one, and keeps it on the events', async () => {
    mkdirSync(join(box.root, 'llama'), { recursive: true });
    writeFileSync(join(box.root, 'llama', 'llama-server.exe'), '');
    const { client, published } = await startStudio({
      llm: {
        build: () => Promise.resolve(1),
        pin: () => Promise.resolve({ build: 12327, assets: [] as never }),
      },
    });

    expect((await client.environment.status()).llama).toEqual({
      state: 'supplied',
      build: 1,
      update: true,
      pinned: 12327,
    });
    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
    expect(published().at(-1)?.llama).toMatchObject({ state: 'supplied', update: true });
  });
});

describe('environment: the system-drive guard', () => {
  // the sandbox stands in for the system drive: the PC's own drive of the temp folder is named as it
  const onSystemDrive = (): void => {
    vi.stubEnv('SystemDrive', parse(box.home).root.slice(0, 2));
  };

  it('keeps the repo studio from installing onto the system drive', async () => {
    onSystemDrive();
    const { client, machine } = await startStudio();
    const refused = await refusalOf(client.environment.install());
    expect(refused.code).toBe('INVALID_INPUT');
    expect(refused.message).toContain('nothing of ours goes there');
    expect(machine.calls.map((call) => call.key)).not.toContain('tar -x');
  });

  it('lets an installed app install there', async () => {
    onSystemDrive();
    const { client } = await startStudio({ mode: 'packaged' });
    expect((await client.environment.install()).state).toBe('installing');
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
  });
});

describe('environment: the torch build follows the hardware', () => {
  /** The PC the studio reads; a window of 0 lets every `refresh` read again. */
  const pc = (facts: Parameters<typeof fakeHardwareProbe>[0]) => {
    const probe = fakeHardwareProbe(facts);
    return { probe, door: { probe, refreshWindowMs: 0 } satisfies HardwareDoor };
  };
  const syncedLock = (machine: { calls: { key: string; spec: { args: readonly string[] } }[] }) =>
    machine.calls.find((call) => call.key === 'uv pip sync')?.spec.args[2];
  const installed = async (client: Client): Promise<void> => {
    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
  };

  it('installs the build the PC gets and reports it in the environment, the status and system.hardware', async () => {
    const { door } = pc(HARDWARE_CLASSES.amd);
    const { client, machine } = await startStudio({ hardware: door });

    await installed(client);

    expect(syncedLock(machine)).toBe('requirements.rocm.lock');
    const status = await client.environment.status();
    expect(status).toMatchObject({ state: 'installed', build: 'rocm' });
    expect(status).not.toHaveProperty('cpu');
    const report = await client.system.hardware();
    expect(report).toMatchObject({
      build: 'rocm',
      device: { vendor: 'amd', name: 'AMD Radeon RX 7900 XTX' },
      warnings: ['unverified'],
      facts: HARDWARE_CLASSES.amd,
    });
    expect((await client.system.status()).hardware).toMatchObject({
      build: 'rocm',
      budgetMb: report.budgetMb,
    });
  });

  it('runs a PC with no adapter on the processor: installed on the cpu build, tier none, the status says so', async () => {
    const { door } = pc(HARDWARE_CLASSES.none);
    const { client, machine } = await startStudio({ hardware: door });

    await installed(client);

    expect(syncedLock(machine)).toBe('requirements.cpu.lock');
    expect(await client.environment.status()).toMatchObject({
      state: 'installed',
      build: 'cpu',
      cpu: true,
    });
    expect((await client.system.status()).hardware).toMatchObject({
      build: 'cpu',
      tier: 'none',
      budgetMb: null,
    });
  });

  it('installs as it always did when the PC could not be read, and the status then says nothing of hardware', async () => {
    const { door } = pc(null);
    const { client, machine } = await startStudio({ hardware: door });

    await installed(client);

    expect(syncedLock(machine)).toBe('requirements.lock');
    expect(await client.environment.status()).toMatchObject({ state: 'installed', build: 'cu130' });
    expect(await client.system.hardware()).toMatchObject({ facts: null, build: 'cu130' });
    expect((await client.system.status()).hardware).toBeUndefined();
  });

  it('reads the PC again on refresh only, so a card swapped in shows at the next refresh', async () => {
    const { probe, door } = pc(HARDWARE_CLASSES.none);
    const { client } = await startStudio({ hardware: door });
    expect(await client.system.hardware()).toMatchObject({ build: 'cpu' });

    probe.facts = HARDWARE_CLASSES.nvidia12;
    expect(await client.system.hardware()).toMatchObject({ build: 'cpu' });
    expect(await client.system.hardware({ refresh: true })).toMatchObject({
      build: 'cu130',
      budgetMb: 12_282,
      device: { vendor: 'nvidia' },
    });
  });

  it('reads nothing without a probe: the studio assumes the NVIDIA path and reports no facts', async () => {
    const { client } = await startStudio();
    expect(await client.system.hardware({ refresh: true })).toMatchObject({
      facts: null,
      build: 'cu130',
      tier: 'unknown',
      budgetMb: null,
    });
  });
});

describe('environment: the doors while the engine is not installed', () => {
  it('refuses a submit and a load of a ComfyUI model at once, with the typed reason and a hint, and queues nothing', async () => {
    const { client } = await startStudio();
    const [project] = await client.projects.list();
    const thread = await client.threads.ensure({
      projectId: project?.id ?? 'prj_0000000000',
      slug: 'coins',
    });
    const model = 'qwen-image-2.1';

    const submit = await refusalOf(
      client.generate.submit({
        projectId: thread.projectId,
        threadId: thread.id,
        model,
        mode: 't2i',
        prompt: 'a coin',
        seeds: [1],
      }),
    );
    const load = await refusalOf(client.memory.load({ targets: [{ model }] }));

    for (const refused of [submit, load]) {
      expect(refused).toMatchObject({
        code: 'ENGINE_UNAVAILABLE',
        data: {
          model,
          reason: 'engine-missing',
          hint: expect.stringContaining('not installed') as string,
        },
      });
    }
    expect(await client.jobs.list({})).toEqual([]);
  });
});

/** The lock hash a status carries, if it carries one. */
const lockOf = (status: EnvironmentStatus): string | undefined =>
  'lock' in status ? status.lock : undefined;

describe('environment: a changed lock', () => {
  it('reads "needs sync", and a sync installs the new lock', async () => {
    const { client } = await startStudio();
    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
    const installed = lockOf(await client.environment.status());
    expect(installed).toMatch(/^[0-9a-f]{64}$/);

    const lock = join(box.resources, 'requirements.lock');
    writeFileSync(lock, `# lock v2\n${readFileSync(lock, 'utf8')}`);
    const stale = await client.environment.status();
    expect(stale).toMatchObject({ state: 'needs-sync', lock: installed });
    const shipped = 'shippedLock' in stale ? stale.shippedLock : undefined;
    expect(shipped).toMatch(/^[0-9a-f]{64}$/);
    expect(shipped).not.toBe(installed);
    expect((await refusalOf(client.environment.install())).code).toBe('CONFLICT');

    expect((await client.environment.sync()).state).toBe('installing');
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
    expect(lockOf(await client.environment.status())).toBe(shipped);
  });
});

describe('environment: refused starts', () => {
  it('refuses while a job waits', async () => {
    const { client, machine } = await startStudio();
    const [project] = await client.projects.list();
    if (project === undefined) throw new Error('no sandbox project');
    const thread = await client.threads.ensure({ projectId: project.id, slug: 'env' });
    await client.queue.pause();
    await client.generate.submit({
      projectId: project.id,
      threadId: thread.id,
      model: 'stub',
      mode: 'pattern',
      prompt: 'a coin',
    });
    expect((await client.queue.status()).queued).toBeGreaterThan(0);

    const refused = await refusalOf(client.environment.install());
    expect(refused.code).toBe('CONFLICT');
    expect(refused.message).toContain('at work');
    expect(machine.calls).toEqual([]);
  });
});

describe('environment: the first run’s switch «Локальна генерація»', () => {
  it('refuses an install while local generation is off, starts nothing, and installs again once it is on', async () => {
    const { client, machine } = await startStudio();
    expect((await client.settings.set({ engine: { local: false } })).engine?.local).toBe(false);

    const refused = await refusalOf(client.environment.install());
    expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'local-off' } });
    expect(machine.calls).toEqual([]);
    expect((await client.environment.status()).state).toBe('not-installed');
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);

    await client.settings.set({ engine: { local: true } });
    expect((await client.environment.install()).state).toBe('installing');
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
  });

  it('leaves an installed engine as it was when the key is set off', async () => {
    const { client } = await startStudio();
    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
    const status = await client.environment.status();
    const record = readFileSync(join(box.home, 'install.json'), 'utf8');

    await client.settings.set({ engine: { local: false } });

    expect(await client.environment.status()).toEqual(status);
    expect(readFileSync(join(box.home, 'install.json'), 'utf8')).toBe(record);
    expect((await client.system.status()).engine.message).toBeUndefined();
  });
});

// The install's rules (one at a time, not over an installed one, the checks, a failed run, the lock) are core's:
// packages/core/src/environment/application/manage-environment.test.ts. Here: the real ports under it.
describe('environment: cancel and stop', () => {
  it('cancels the run, stops only the fake child and leaves "not installed"', async () => {
    const { client, machine, published } = await startStudio({
      machine: { hangOn: 'uv pip sync' },
    });
    await client.environment.install();
    // the step is announced before its command starts: cancel only once the hanging command runs
    await machine.hanging;
    expect(await client.environment.status()).toMatchObject({
      state: 'installing',
      step: 'packages',
    });

    expect(await client.environment.cancel()).toMatchObject({ state: 'not-installed' });
    expect(machine.stopped).toEqual(['uv pip sync']);
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
    expect(existsSync(join(box.home, 'install.lock'))).toBe(false);
    expect(published().at(-1)).toMatchObject({ state: 'not-installed' });
    expect((await client.system.status()).engine.message).toContain(NOT_INSTALLED_NOTE);
    // Idle cancel is just the status.
    expect(await client.environment.cancel()).toMatchObject({ state: 'not-installed' });
  });

  it('aborts a running install when the studio shuts down, then leaves no lock behind', async () => {
    const { app, client, machine } = await startStudio({ machine: { hangOn: 'uv pip sync' } });
    await client.environment.install();
    // the step is announced before its command starts: stop only once the hanging command runs
    await machine.hanging;
    expect(await client.environment.status()).toMatchObject({
      state: 'installing',
      step: 'packages',
    });
    await app.stop();
    expect(machine.stopped).toEqual(['uv pip sync']);
    expect(existsSync(join(box.home, 'install.lock'))).toBe(false);
  });
});
