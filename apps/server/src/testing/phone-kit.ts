import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  MAIN_WORKSPACE_ID,
  RIGHT_PROCEDURES,
  RPC_PREFIX,
  SPA_CLIENT_NAME,
} from '@onart/contracts';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { afterEach, beforeEach } from 'vitest';

import { loadConfig } from '../config.ts';
import { createApp } from '../create-app.ts';
import { runtimeLayout } from '../runtime-layout.ts';
import { noGpu } from './no-gpu.ts';
import { phoneFetch } from './phone-client.ts';
import { clientFor, fakeEngines } from './studio-world.ts';

import type { RunningStudio, StudioApp } from '../create-app.ts';
import type { Client } from './studio-world.ts';

/** The kit of the tests of what another device may call: a studio whose side effects are recorders, a phone client by `Host`, and one call of every held procedure. */

/** The network of a phone test's studio: none, so a call the guard lets through fails as an unreachable network does. */
const noNetwork: typeof fetch = () => Promise.reject(new TypeError('fetch failed'));

/** The tailnet name a test phone reaches the studio by. */
export const TAILNET = 'pc.tailnet.ts.net';
/** The Tailscale user a test phone is logged in as. */
export const USER = 'lead@example.test';

/** A client that reaches the studio on `port` with `host` as its `Host` (and `user` as the Tailscale user): another device. */
export const clientAs = (port: number, host: string, user?: string): Client =>
  createORPCClient(
    new RPCLink({
      url: `http://${host}${RPC_PREFIX}`,
      headers: { [CLIENT_HEADER]: SPA_CLIENT_NAME },
      fetch: phoneFetch(port, host, user),
    }),
  );

/** The procedures that stand under one of the rights: another device calls them only while the right is on. */
export const listedUnderRights: readonly string[] = Object.values(RIGHT_PROCEDURES).flat();

/** The call of `name` in a table of calls; a name the table lacks fails the test. */
export const callOf = (calls: Record<string, () => Promise<unknown>>, name: string) => {
  const call = calls[name];
  if (call === undefined) {
    throw new Error(`no call of ${name} in the table`);
  }
  return call;
};

/** What the studio's recorders saw, and where its folders are. */
export interface PhoneWorld {
  dataDir: string;
  loraDir: string;
  events: { shutdown: number; opened: string[]; revealed: string[] };
  /** Starts a studio on port 0 in `dataDir`; it stops after the test. */
  startStudio: () => Promise<{ studio: RunningStudio; local: Client; port: number }>;
}

/**
 * Registers the hooks of a test file and answers its world: a fresh data folder per test and every studio it started stopped after it.
 * A studio whose every side effect is a recorder or a refusal, so a guard that failed could never touch the PC: the folder opener and the
 * revealer record, the installer's runner fails, there is no model root to download into, the engines are the fakes and the hubs
 * reach no network, so a call the guard lets through never starts the PC's own engine or fetches a catalog.
 */
export function usePhoneWorld(): PhoneWorld {
  const apps: StudioApp[] = [];
  const world: PhoneWorld = {
    dataDir: '',
    loraDir: '',
    events: { shutdown: 0, opened: [], revealed: [] },
    startStudio: async () => {
      const { dataDir, loraDir, events } = world;
      // the engine home and its folder are the test's: an `environment.install` or `.sync` a granted right lets through builds
      // there (an update builds beside the home in use), never beside the repo's engine
      const layout = {
        ...runtimeLayout(),
        engineHome: () => join(dataDir, 'engines', 'comfy'),
        enginesDir: () => join(dataDir, 'engines'),
      };
      const app = createApp(await loadConfig({ dataDir, port: 0 }, layout), {
        gpu: noGpu,
        layout,
        engines: fakeEngines,
        onShutdown: () => {
          events.shutdown += 1;
        },
        revealer: {
          reveal: (path) => {
            events.revealed.push(path);
            return Promise.resolve();
          },
        },
        loras: {
          folders: [loraDir],
          dropFolder: loraDir,
          opener: {
            open: (path: string) => {
              events.opened.push(path);
              return Promise.resolve();
            },
          },
        },
        installer: {
          run: () => Promise.reject(new Error('the guard let an install through')),
          freeSpace: () => 0,
        },
        hub: { fetch: noNetwork },
        helpers: { web: { fetch: noNetwork } },
        models: {
          roots: [],
          opener: {
            open: (path: string) => {
              events.opened.push(path);
              return Promise.resolve();
            },
          },
        },
      });
      apps.push(app);
      const studio = await app.start();
      return { studio, local: clientFor(studio.url), port: studio.port };
    },
  };
  beforeEach(() => {
    world.dataDir = mkdtempSync(join(tmpdir(), 'server-phone-'));
    world.loraDir = join(world.dataDir, 'loras');
    mkdirSync(world.loraDir);
    world.events = { shutdown: 0, opened: [], revealed: [] };
  });
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.stop()));
    rmSync(world.dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  return world;
}

/** The calls of the folder moves (the gallery's and the other folders'), all PC-only. */
const folderMoveCalls = (client: Client): Record<string, () => Promise<unknown>> => ({
  'gallery.move': () => client.gallery.move({ to: 'E:\\phone\\gallery' }),
  'gallery.room': () => client.gallery.room({ to: 'E:\\phone\\gallery' }),
  'folders.move': () => client.folders.move({ kind: 'models', to: 'E:\\phone\\models' }),
  'folders.cancel': () => client.folders.cancel(),
  'folders.room': () => client.folders.room({ kind: 'models', to: 'E:\\phone\\models' }),
  'folders.status': () => client.folders.status(),
});

/** The frame procedures that show or write a path of the PC: the file manager, the OS drag and the development pictures. */
const framePathCalls = (client: Client): Record<string, () => Promise<unknown>> => ({
  'frames.reveal': () => client.frames.reveal({ id: 'frm_0123456789' }),
  'frames.areas': () => client.frames.areas({ frameId: 'frm_0123456789' }),
  'frames.dragFile': () => client.frames.dragFile({ id: 'frm_0123456789' }),
});

/** The calls of the disk section's acts: emptying the trashes and removing an old engine build, both the user's alone. */
const storageCalls = (client: Client): Record<string, () => Promise<unknown>> => ({
  'storage.emptyTrash': () => client.storage.emptyTrash(),
  'storage.removeBuild': () => client.storage.removeBuild({ key: 'engine:e:\\engines\\comfy-old' }),
});

/** The calls of the move to another PC: the settings and gallery files, written and read by paths of the PC. */
const transferCalls = (client: Client): Record<string, () => Promise<unknown>> => ({
  'transfer.exportSettings': () => client.transfer.exportSettings({ folder: 'E:\\phone\\moved' }),
  'transfer.previewSettings': () => client.transfer.previewSettings({ file: 'E:\\phone\\a.onart' }),
  'transfer.importSettings': () => client.transfer.importSettings({ file: 'E:\\phone\\a.onart' }),
  'transfer.galleryContents': () => client.transfer.galleryContents(),
  'transfer.exportGallery': () => client.transfer.exportGallery({ folder: 'E:\\phone\\moved' }),
  'transfer.previewGallery': () => client.transfer.previewGallery({ file: 'E:\\phone\\g.onart' }),
  'transfer.importGallery': () => client.transfer.importGallery({ file: 'E:\\phone\\g.onart' }),
  'transfer.status': () => client.transfer.status(),
  'transfer.cancel': () => client.transfer.cancel(),
});

/** The calls of the app update's acts: pressing «Оновити» and ending it, the user's alone. */
const updateCalls = (client: Client): Record<string, () => Promise<unknown>> => ({
  'update.apply': () => client.update.apply(),
  'update.cancel': () => client.update.cancel(),
});

/** The calls the window's own channel takes: its commands, its replies and its log lines. */
const windowCalls = (client: Client): Record<string, () => Promise<unknown>> => ({
  'ui.command': () => client.ui.command({ command: { kind: 'state' } }),
  'ui.reply': () => client.ui.reply({ id: 'phone-guard', done: true }),
  'ui.log': () =>
    client.ui.log({ lines: [{ level: 'error', source: 'console', text: 'phone-guard' }] }),
});

/** One call of every procedure another device is held from (the PC-only ones and those under a right), with an input that would succeed or fail on its own merits. */
export const restrictedCalls = (client: Client): Record<string, () => Promise<unknown>> => ({
  'system.shutdown': () => client.system.shutdown(),
  'system.switchDataFolder': () =>
    client.system.switchDataFolder({ dataDir: join(tmpdir(), 'phone-guard-switch') }),
  'agent.retry': () => client.agent.retry(),
  ...windowCalls(client),
  ...transferCalls(client),
  'agent.report': () => client.agent.report({ outcome: 'INTERNAL' }),
  'https.status': () => client.https.status(),
  'system.free': () => client.system.free(),
  'system.stopEngine': () => client.system.stopEngine(),
  'system.startEngine': () => client.system.startEngine(),
  'system.load': () => client.system.load({}),
  'models.delete': () => client.models.delete({ id: 'phone-guard' }),
  'models.deleteFile': () =>
    client.models.deleteFile({
      model: 'x',
      root: 'E:\\models',
      path: 'diffusion_models/x.safetensors',
    }),
  'models.undoDelete': () => client.models.undoDelete({ holdId: 'hold_0123456789abcdef' }),
  'models.openFolder': () => client.models.openFolder({ id: 'phone-guard' }),
  'models.revealFile': () => client.models.revealFile({ kind: 'llm', id: 'phone-guard' }),
  'loras.delete': () => client.loras.delete({ name: 'phone-guard.safetensors' }),
  'loras.undoDelete': () => client.loras.undoDelete({ holdId: 'hold_0123456789abcdef' }),
  'llm.delete': () => client.llm.delete({ id: 'phone-guard.gguf' }),
  'llm.deleteFile': () => client.llm.deleteFile({ id: 'phone-guard-mmproj.gguf' }),
  'llm.undoDelete': () => client.llm.undoDelete({ holdId: 'hold_0123456789abcdef' }),
  'settings.set': () => client.settings.set({ history: { depth: 30 } }),
  'settings.testLlm': () => client.settings.testLlm(),
  'cloud.check': () => client.cloud.check({ id: 'openai-compatible-1' }),
  'settings.dataFolderCheck': () =>
    client.settings.dataFolderCheck({ path: join(tmpdir(), 'phone-guard-data-folder') }),
  'environment.install': () => client.environment.install(),
  'environment.sync': () => client.environment.sync(),
  'environment.cancel': () => client.environment.cancel(),
  'models.download': () => client.models.download({ targets: [] }),
  'models.install': () => client.models.install({ repo: 'phone/guard', revision: '0'.repeat(40) }),
  'models.cancelDownload': () => client.models.cancelDownload(),
  'models.deleteLeftover': () =>
    client.models.deleteLeftover({ catalog: 'models', target: 'phone-guard', role: 'vae' }),
  'models.dismissFailed': () =>
    client.models.dismissFailed({ catalog: 'models', target: 'phone-guard', role: 'vae' }),
  ...folderMoveCalls(client),
  ...framePathCalls(client),
  'frames.purge': () => client.frames.purge({ all: true, workspaceId: MAIN_WORKSPACE_ID }),
  ...storageCalls(client),
  ...updateCalls(client),
  'projects.delete': () => client.projects.delete({ id: 'prj_0123456789' }),
  'projects.undelete': () => client.projects.undelete({ id: 'prj_0123456789' }),
  'workspaces.delete': () => client.workspaces.delete({ id: 'wsp_0123456789' }),
  'workspaces.setStorage': () =>
    client.workspaces.setStorage({ id: 'wsp_0123456789', root: 'E:\\phone\\place' }),
  'projects.relocate': () =>
    client.projects.relocate({ id: 'prj_0123456789', outputRoot: 'E:\\phone\\folder' }),
  'loras.openFolder': () => client.loras.openFolder(),
  'loras.download': () =>
    client.loras.download({
      model: 'qwen-image-2.1',
      repo: 'someone/ink-lora',
      path: 'ink.safetensors',
    }),
  'loras.cancelDownload': () =>
    client.loras.cancelDownload({ repo: 'someone/ink-lora', path: 'ink.safetensors' }),
  'llm.download': () =>
    client.llm.download({ repo: 'unsloth/Qwen3.5-4B-GGUF', path: 'Qwen3.5-4B-Q6_K.gguf' }),
  'llm.cancelDownload': () =>
    client.llm.cancelDownload({ repo: 'unsloth/Qwen3.5-4B-GGUF', path: 'Qwen3.5-4B-Q6_K.gguf' }),
  'helpers.download': () => client.helpers.download({ id: 'upscaler:phone-guard.pth' }),
  'helpers.cancel': () => client.helpers.cancel({}),
  'helpers.openFolder': () => client.helpers.openFolder({ kind: 'upscaler' }),
  'settings.openFolder': () => client.settings.openFolder({ path: 'C:\\Windows' }),
  'helpers.delete': () => client.helpers.delete({ id: 'upscaler:phone-guard.pth' }),
  'helpers.undoDelete': () => client.helpers.undoDelete({ holdId: 'hold_0123456789abcdef' }),
  'llm.restart': () => client.llm.restart(),
  'llm.openFolder': () => client.llm.openFolder({}),
  'assets.import': () =>
    client.assets.import({ projectId: 'prj_0123456789', path: 'C:\\Windows\\win.png' }),
});
