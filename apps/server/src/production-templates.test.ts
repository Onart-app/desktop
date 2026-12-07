import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES } from '@onart/comfy-template';
import { makeEntryStore } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { productionTemplates } from './production-templates.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { TemplateEntry } from '@onart/contracts';

const BUILT_ID = 'image-built-in-this-folder';

let dataDir: string;
let app: StudioApp | undefined;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-production-templates-'));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await app?.stop();
  app = undefined;
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** A shipped entry under another id: what a refresh in the user's studio would have built into the data folder. */
const builtEntry = (): TemplateEntry => {
  const shipped = TEMPLATE_ENTRIES[0];
  if (shipped === undefined) {
    throw new Error('no shipped entry');
  }
  return { ...shipped, manifest: { ...shipped.manifest, id: BUILT_ID } };
};

describe('the template door of a port-pinned studio', () => {
  it('lists the entries built in its own data folder and reaches no network part', async () => {
    // the test's own client talks to the studio over loopback; anything else is the network
    const real = fetch;
    const outside: string[] = [];
    vi.stubGlobal('fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname !== '127.0.0.1') {
        outside.push(url.href);
        return Promise.reject(new Error('the network was reached'));
      }
      return real(input, init);
    });
    await makeEntryStore({ dir: join(dataDir, 'catalog', 'templates') }).commit(
      { entries: [builtEntry()], unbuilt: [] },
      () => true,
    );
    const layout = runtimeLayout();
    const config = await loadConfig({ dataDir, port: 0 }, layout);
    const door = productionTemplates(config);
    expect([door.source, door.lookup, door.search, door.header, door.thumb]).toEqual(
      Array.from({ length: 5 }, () => undefined),
    );

    app = createApp(config, { gpu: noGpu, layout, templates: door });
    const client = clientFor((await app.start()).url);
    const listed = await client.models.list({ missing: true });
    expect(listed.map((model) => model.id)).toContain(BUILT_ID);
    expect(outside).toEqual([]);
  });
});
