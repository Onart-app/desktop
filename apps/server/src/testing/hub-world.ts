import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { HUB_PAGE, HubListSchema, LoraDownloadEventSchema } from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';
import { stubAdapter } from '@onart/stub';

import { civitaiDoors, routedFetch, startFakeCivitai } from './fake-civitai.ts';
import { startFakeHf } from './fake-hf.ts';
import { hubRepos, STUB_BASE } from './fake-hf-repos.ts';
import { noGpu } from './no-gpu.ts';
import { phoneFetch } from './phone-client.ts';
import {
  downloaderOver,
  eventsOf,
  fakeEngines,
  hfDoors,
  sandboxThread,
  worldHolder,
} from './studio-world.ts';
import { qwenImage21Adapter } from './qwen-adapter.ts';
import { waitFor } from '@onart/contracts/testing';

import type { FakeCivitai, FakeCivitaiOptions } from './fake-civitai.ts';
import type { FakeHf } from './fake-hf.ts';
import type { RunningStudio, StudioApp } from '../create-app.ts';
import type { LoraHubOverrides } from '../lora-hub.ts';
import type { DeletionOverrides } from '../model-deletion.ts';
import type { Client } from './studio-world.ts';
import type { LoraDownloadEvent, Manifest, StudioEvent } from '@onart/contracts';

export const QWEN = 'qwen-image-2.1';
export const INK = { repo: 'acme/qwen-ink', path: 'qwen-ink.safetensors' } as const;
export const INK_NAME = 'hf\\acme\\qwen-ink\\qwen-ink.safetensors';
export const TAILNET = 'pc.tailnet.ts.net';

const holder = worldHolder({ prefix: 'lora-hub' });

/** The test's own temp folder (its models root, data dir and fake folders live under it). */
export const baseDir = (): string => holder.get().base();

/** Registers the hooks that make and remove the temp folders and stop the studios and fakes; call once per test file. */
export const useHubWorld = (): void => {
  holder.use();
};

/** The stub model with a hub base, so the stub path can take a LoRA from the fake; `civitaiBases` are the Civitai base names of its family. */
const registry = (civitaiBases?: readonly string[]) => {
  const stubLoras = stubAdapter.manifest.loras;
  if (stubLoras === undefined) {
    throw new Error('the stub model takes no LoRAs');
  }
  const stubManifest: Manifest = {
    ...stubAdapter.manifest,
    loras: {
      ...stubLoras,
      hub: {
        baseModels: [STUB_BASE],
        ...(civitaiBases === undefined ? {} : { civitaiBases: [...civitaiBases] }),
      },
    },
  };
  return makeAdapterRegistry([qwenImage21Adapter, { ...stubAdapter, manifest: stubManifest }]);
};

/** What a test varies about the studio. */
export interface Options {
  hub?: LoraHubOverrides;
  /** Free bytes the download chain's disk probe reports. */
  freeBytes?: number;
  /** The undo window of a delete; the real 60 s otherwise. */
  deletion?: DeletionOverrides;
  /** The token the fake Hugging Face accepts for its gated repos (none: no token opens them). */
  hfToken?: string;
  /** A fake Civitai beside the fake Hugging Face, and the Civitai base names the stub model's family has (the stub's `civitaiBases`). */
  civitai?: FakeCivitaiOptions & { bases: readonly string[] };
}

/** A running test studio with its typed client, the fake Hugging Face, the models root and the event readers. */
export interface Harness {
  readonly client: Client;
  readonly studio: RunningStudio;
  readonly app: StudioApp;
  readonly hf: FakeHf;
  /** The fake Civitai, when the test asked for one. */
  readonly civitai: FakeCivitai | undefined;
  readonly root: string;
  /** The `loras.download` events so far. */
  readonly downloads: () => LoraDownloadEvent[];
  /** Every event of this type so far. */
  readonly events: (type: StudioEvent['type']) => StudioEvent[];
  readonly project: { id: `prj_${string}` };
  readonly thread: { id: `thr_${string}` };
}

/** A studio over temp roots and a fake Hugging Face; the real network and the user's folders are never touched. */
export const startHub = async (options: Options = {}): Promise<Harness> => {
  const kit = holder.get();
  const hf = kit.keep(
    await startFakeHf({
      ...(await hubRepos()),
      ...(options.hfToken === undefined ? {} : { token: options.hfToken }),
    }),
  );
  const civitai =
    options.civitai === undefined ? undefined : kit.keep(await startFakeCivitai(options.civitai));
  const root = join(kit.base(), 'models');
  mkdirSync(root, { recursive: true });
  const doors = hfDoors(hf, root, {
    ...options,
    ...(civitai === undefined
      ? {}
      : { hub: { ...options.hub, ...civitaiDoors(civitai, hf.fetch) } }),
  });
  const { app, studio, client } = await kit.start({
    dataDir: join(kit.base(), 'data'),
    modelsHome: root, // the studio's download root: the only one a delete may move files out of
    options: {
      engines: fakeEngines,
      gpu: noGpu,
      adapters: registry(options.civitai?.bases),
      missingFiles: () => Promise.resolve([]),
      ...doors,
      ...(civitai === undefined
        ? {}
        : {
            models: {
              ...doors.models,
              downloader: downloaderOver(routedFetch(civitai, hf.fetch), options.freeBytes),
            },
          }),
      ...(options.deletion && { deletion: options.deletion }),
    },
  });
  const { project, thread } = await sandboxThread(client, 'lora-hub');
  return {
    client,
    studio,
    app,
    hf,
    civitai,
    root,
    downloads: () =>
      eventsOf(studio, 'loras.download').map((event) => LoraDownloadEventSchema.parse(event.data)),
    events: (type) => eventsOf(studio, type),
    project,
    thread,
  };
};

/** The list once the filler has read every repo's detail and headers (the 2512 and Krea repos are gone by then). */
export const filledList = async (h: Harness, model = QWEN) => {
  let latest = HubListSchema.parse(await h.client.loras.hubList({ model, limit: HUB_PAGE.max }));
  await waitFor(async () => {
    latest = HubListSchema.parse(await h.client.loras.hubList({ model, limit: HUB_PAGE.max }));
    return (
      latest.items.length > 0 &&
      latest.items.every((item) => item.files !== undefined || item.local !== undefined)
    );
  }, 'the filler');
  return latest;
};

/** The states the `loras.download` events of one repo went through, in order. */
export const stateNames = (events: LoraDownloadEvent[], repo: string): string[] =>
  events.filter((event) => event.repo === repo).map((event) => event.state);

/** A GET with a hand-set Host (the built-in fetch cannot set one): the status, type, cache header and body. */
export const hubGet = async (
  port: number,
  host: string,
  path: string,
): Promise<{ status: number; type: string | null; cache: string | null; body: Buffer }> => {
  const response = await phoneFetch(port, host)(new Request(`http://${host}${path}`));
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    cache: response.headers.get('cache-control'),
    body: Buffer.from(await response.arrayBuffer()),
  };
};
