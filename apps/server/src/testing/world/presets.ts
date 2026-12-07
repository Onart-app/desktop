/**
 * The presets: named sequences of the same calls a reviewer could make by hand through `POST /control/rpc/<procedure>`,
 * that flip a running scene to a state worth looking at (a download held, the hub offline, a missing file chosen).
 */
import { join } from 'node:path';

import { bigGgufRepos, GEMMA_REPO } from '../fake-hf-gguf.ts';
import { diffusionFileName, DUSK_MODEL } from './diffusion-entries.ts';
import { HELD_PATH, HELD_REPO } from './hub-repos.ts';
import { PRESET_GROUPS } from './preset-groups.ts';
import { countOf } from './query-count.ts';
import {
  RELEASE_HELD_LORA,
  RELEASE_HELD_MODELS,
  STATE_PRESETS,
  WORLD_GPU,
} from './state-presets.ts';
import {
  addFrames,
  agentCall,
  endStartInFlight,
  holdAndDownload,
  LLM_GEMMA,
  llmServerPreset,
  qwenFiles,
  QWEN,
  sandboxOf,
  shellClient,
} from './scene-kit.ts';
import { waitFor } from '@onart/contracts/testing';

import type { DiffusionEntry, ProjectId } from '@onart/contracts';
import type { World } from './world.ts';

const setVariant = (world: World, role: string, variant: string) =>
  world.client.settings.set({ models: { variants: { [QWEN]: { [role]: variant } } } });

/** A file of the Qwen target and the share of its download to wait for. */
interface DownloadAt {
  readonly role: string;
  readonly variant: string;
  readonly low: number;
  readonly high: number;
}

/** Waits until the file of a role and variant has a download in progress at `low`–`high` percent. */
const waitDownload = (world: World, at: DownloadAt) =>
  waitFor(
    async () => {
      const file = (await qwenFiles(world))?.files.find(
        (one) => one.role === at.role && one.variant?.id === at.variant,
      );
      const percent = file?.download?.percent;
      return percent !== undefined && percent >= at.low && percent <= at.high;
    },
    `${at.role} ${at.variant} to reach ${String(at.low)}-${String(at.high)} %`,
  );

/** Nudges the hub client: ages the caches so the next call refreshes, then asks once so the new state is recorded. */
const refreshHub = async (world: World, model = QWEN) => {
  world.expireHubCache();
  const list = await world.client.loras.hubList({ model });
  return list.fetch;
};

/** The most frames `gallery/frames` makes. */
const FRAMES_MAX = 1000;

/**
 * Adds `?n=` stub frames to the sandbox project, in the thread `bulk`, and waits for them (the scroll of 500+ frames). Answers the
 * project they went to, which is not necessarily the one on screen.
 */
const makeFrames = async (
  world: World,
  query: URLSearchParams,
): Promise<{ frames: number; project: { id: ProjectId; name: string; slug: string } }> => {
  const n = countOf(query, 'n', 500, { max: FRAMES_MAX });
  const project = await sandboxOf(world.client);
  await addFrames(world, project, 'bulk', n);
  return { frames: n, project: { id: project.id, name: project.name, slug: project.slug } };
};

/** The most projects `projects/many` makes. */
const MANY_MAX = 300;
/** The most repos `llm/big-catalog` adds. */
const BIG_CATALOG_MAX = 3000;

/**
 * Makes `n` projects, oldest first, each with a note turn by an agent (its activity, a millisecond apart so the
 * order is the creation order), and pins the first `pinned` of them (also a millisecond apart: `pinnedAt` ties would fall back to random ids). Answers the ids in order.
 */
const makeManyProjects = async (world: World, query: URLSearchParams) => {
  const n = countOf(query, 'n', 30, { max: MANY_MAX });
  const pinned = Math.min(countOf(query, 'pinned', 0, { max: MANY_MAX }), n);
  const { client } = world;
  const made: ProjectId[] = [];
  for (let index = 1; index <= n; index += 1) {
    const label = String(index).padStart(3, '0');
    const slug = `many-${label}`;
    const project = await client.projects.add({
      slug,
      name: `Колекція ${label}`,
      outputRoot: join(world.dataDir, 'projects', slug),
    });
    await client.threads.ensure({ projectId: project.id, slug: 'notes' });
    await client.turns.post({
      projectId: project.id,
      thread: 'notes',
      author: 'agent:world',
      message: `Нотатка ${label}`,
    });
    made.push(project.id);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  for (const id of made.slice(0, pinned)) {
    await client.projects.pin({ id, pinned: true });
    // a millisecond apart, so the pin times differ and the pinned block keeps the creation order
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  return { projects: made };
};

/** The facts of a program that is not ours and holds the port, for `agent/port-busy`. */
const FOREIGN_LISTENER = {
  pid: 4242,
  parentPid: 1,
  exePath: 'C:\\Tools\\other-server.exe',
  commandLine: 'other-server.exe --listen',
  startedAt: '2026-10-19T09:00:00.000Z',
} as const;

/** Switches the MCP server off, as the studio's own shell, and waits until it is down. */
const mcpOff = async (world: World): Promise<unknown> => {
  await shellClient(world).settings.set({ agent: { mcp: { enabled: false } } });
  await waitFor(
    async () => (await world.client.agent.status()).state === 'off',
    'the MCP server to stop',
  );
  return world.client.agent.status();
};

/** Moves the MCP switch off and on again: the retry of a failed server. */
const retryMcp = async (world: World, wanted: 'listening' | 'failed'): Promise<unknown> => {
  await mcpOff(world);
  // as the studio's own shell, so the switch is no agent call in the log
  await shellClient(world).settings.set({ agent: { mcp: { enabled: true } } });
  await waitFor(
    async () => (await world.client.agent.status()).state === wanted,
    `the MCP server to be ${wanted}`,
  );
  return world.client.agent.status();
};

/** Reads the catalog until `ready` holds for its rows (the refresh runs when the rows are read, in the background). */
async function waitForPage(
  world: World,
  ready: (items: readonly DiffusionEntry[]) => boolean,
): Promise<readonly DiffusionEntry[]> {
  let items: readonly DiffusionEntry[] = [];
  await waitFor(async () => {
    items = (await world.client.models.catalog({ filters: { memory: 'all' }, limit: 100 })).items;
    return ready(items);
  }, 'the catalog of templates to refresh');
  return items;
}

/** A preset: what it does and the function. */
export interface Preset {
  readonly about: string;
  /**
   * What the preset stands on, checked before `run`: the reason it cannot run in the world's state now, or undefined. The control
   * server answers the reason at once, where the preset would have waited for a state that never comes.
   */
  readonly needs?: (world: World) => Promise<string | undefined>;
  readonly run: (world: World, query: URLSearchParams) => Promise<unknown>;
}

/** What the list says first about the presets of a group, by the start of their name: the scene they are made for. */
const SCENE_NOTES: Readonly<Record<string, string>> = {
  'memory/': 'Scene `memory` (or after `memory/reset`).',
  'llm/': 'Scene `llm` or `memory` (the helper is the studio’s own).',
  'agent/': 'Scene `agent`.',
  'loras/': 'Scene `loras`.',
  'diffusion/': 'Scene `diffusion`.',
  'cloud/': 'Scene `cloud`.',
};

/** The presets with the scene note of their group in front of their line. */
const withSceneNotes = (presets: Readonly<Record<string, Preset>>): Record<string, Preset> =>
  Object.fromEntries(
    Object.entries(presets).map(([name, preset]) => {
      const group = Object.keys(SCENE_NOTES).find((prefix) => name.startsWith(prefix));
      const note = group === undefined ? undefined : SCENE_NOTES[group];
      return [name, note === undefined ? preset : { ...preset, about: `${note} ${preset.about}` }];
    }),
  );

/** Every preset by name (`POST /control/preset/<name>`). */
export const PRESETS: Readonly<Record<string, Preset>> = withSceneNotes({
  ...PRESET_GROUPS,
  ...STATE_PRESETS,
  'agent/port-busy': {
    about:
      'another program takes the MCP port and the switch goes off and on: failed / port-busy, the switch still on',
    run: async (world) => {
      const { port } = await world.client.agent.status();
      world.mcp.add(FOREIGN_LISTENER, port);
      return retryMcp(world, 'failed');
    },
  },
  'agent/recover': {
    about: 'the foreign program leaves the port and the switch goes off and on: listening again',
    run: async (world) => {
      world.mcp.remove(FOREIGN_LISTENER.pid);
      return retryMcp(world, 'listening');
    },
  },
  'agent/off': {
    about: 'switch the MCP server off',
    run: mcpOff,
  },
  'agent/calls': {
    about:
      'add ?n=30 more calls (one procedure each, alternating the doors) to the log, to scroll it',
    run: async (world, query) => {
      const n = countOf(query, 'n', 30, { max: 500 });
      for (let index = 1; index <= n; index += 1) {
        const channel = index % 2 === 0 ? 'mcp' : 'cli';
        await agentCall(world, {
          channel,
          agent: `agent:Project${String(index % 3)}`,
          action: channel === 'mcp' ? 'jobs' : 'status',
          uuid: `bulk-${String(Date.now())}-${String(index)}`,
        });
      }
      return { added: n };
    },
  },
  'models/reset': {
    about:
      'cancel downloads, release the holds, choose the default variants and put the encoder on the GPU',
    run: async (world) => {
      world.switches.heldModels.clear();
      world.switches.modelStatus = undefined;
      await world.client.models.cancelDownload();
      await setVariant(world, 'diffusion', 'int8_convrot');
      await setVariant(world, 'textEncoder', 'int8_convrot');
      await world.client.settings.set({ devices: { textEncoder: { [QWEN]: 'gpu' } } });
      return { ok: true };
    },
  },
  'models/diffusion-int4-missing': {
    about: 'choose the INT4 diffusion (not on disk): a dimmed row with a download icon',
    run: (world) => setVariant(world, 'diffusion', 'int4_convrot'),
  },
  'models/diffusion-int4-held': {
    about: 'choose INT4, download it and hold the body at about 40 %',
    run: async (world) => {
      world.switches.heldModels.add('qwen_image_2.1_int4_convrot.safetensors');
      await setVariant(world, 'diffusion', 'int4_convrot');
      await world.client.models.download({
        files: [{ target: QWEN, role: 'diffusion', variant: 'int4_convrot' }],
      });
      await waitDownload(world, { role: 'diffusion', variant: 'int4_convrot', low: 30, high: 50 });
      return { ok: true };
    },
  },
  'models/encoder-bf16-cpu': {
    about:
      'choose the BF16 encoder (on disk, flagged cpu) and put the encoder on the CPU: the switch is enabled',
    run: async (world) => {
      await setVariant(world, 'textEncoder', 'bf16');
      return world.client.settings.set({ devices: { textEncoder: { [QWEN]: 'cpu' } } });
    },
  },
  'models/encoder-w4a8-missing': {
    about: 'choose the W4A8 encoder (not on disk): a Qwen submit is answered CONFLICT model-files',
    run: (world) => setVariant(world, 'textEncoder', 'w4a8'),
  },
  'models/download-fails': {
    about: 'the model host answers 503 to the next download (a failed row); `?off=1` clears it',
    run: (world, query) => {
      world.switches.modelStatus = query.get('off') === '1' ? undefined : 503;
      return Promise.resolve({ modelStatus: world.switches.modelStatus ?? null });
    },
  },
  'loras/online': {
    about:
      'the fake Hugging Face answers normally again; waits (at most the Retry-After plus 3 s) until the list reads fresh',
    run: async (world) => {
      world.switches.hubMode = 'ok';
      // a failed refresh backs off (the harness's retry knob is 1.5 s; a 429 waits its Retry-After): ask until fresh
      let fetch = await refreshHub(world);
      for (
        let waited = 0;
        fetch.state !== 'fresh' && waited < (world.switches.retryAfterSec + 3) * 1000;
        waited += 500
      ) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        fetch = await refreshHub(world);
      }
      return { fetch };
    },
  },
  'loras/offline': {
    about:
      'the fake Hugging Face is unreachable; the cache is aged and asked once, so the state reads offline',
    run: async (world) => {
      world.switches.hubMode = 'offline';
      return { fetch: await refreshHub(world) };
    },
  },
  'loras/rate-limited': {
    about:
      'every /api/ call answers 429 (`?retry=<seconds>`, default 20); the state reads rate-limited with a retry time',
    run: async (world, query) => {
      world.switches.retryAfterSec = Number(query.get('retry') ?? 20);
      world.switches.hubMode = 'rate-limited';
      return { fetch: await refreshHub(world) };
    },
  },
  'loras/release-held': RELEASE_HELD_LORA,
  'loras/hold-again': {
    about: 'hold the big LoRA at about 40 % and download it',
    run: async (world) => {
      await holdAndDownload(world, QWEN, HELD_REPO, HELD_PATH);
      return { ok: true };
    },
  },
  'gallery/frames': {
    about:
      '`?n=500`: adds n stub frames to the sandbox project (thread `bulk`, 16 seeds a turn, four aspects) and waits for them; answers `{ frames, project: { id, name, slug } }`, the project they went to: open that one, it may not be the one on screen',
    run: makeFrames,
  },
  'projects/many': {
    about:
      '`?n=30&pinned=0`: adds n projects (`many-001`…, oldest first, each with a note turn by an agent: its activity) and pins the first `pinned`; answers `{ projects: ProjectId[] }` in creation order (open `/p/<id>`)',
    run: makeManyProjects,
  },
  'llm/ready': llmServerPreset(
    "the helper is the studio's own server and it is up: a load lease starts the fake llama-server (state `starting`, then `ready`); a start still in flight after `llm/loading` is cancelled first",
    'ready',
    async (world) => {
      await endStartInFlight(world);
      return world.client.llm.restart();
    },
    'loaded',
  ),
  'llm/failed': llmServerPreset(
    'the next start of the studio’s llama-server fails with «out of memory» (state `failed`, reason `out-of-memory`; «Спробувати знову» = llm.restart, which then starts); a start still in flight after `llm/loading` is cancelled first',
    'failed',
    async (world) => {
      await endStartInFlight(world);
      world.llama.scripts.push({ failWith: 'ggml_cuda: cudaMalloc failed: out of memory' });
      return world.client.llm.restart();
    },
  ),
  'llm/no-model': llmServerPreset(
    'the source is the studio and no model is active (state `no-model`)',
    'no-model',
    (world) => world.client.settings.set({ llm: { local: { active: '' } } }),
  ),
  'llm/external': {
    about:
      'the helper is an external server (source `external`): the studio runs none, state `stopped`',
    run: async (world) => {
      await world.client.settings.set({ llm: { source: 'external' } });
      return world.client.llm.server();
    },
  },
  // the first name of `world/gpu`: it drives the diffusion catalog's fit marks as well
  'llm/gpu': { ...WORLD_GPU, about: `alias of \`world/gpu\`: ${WORLD_GPU.about}` },
  'llm/big-catalog': {
    about:
      '`?n=1500`: adds n fake GGUF repos (allow-listed authors, sizes from under 1 GB to 70 GB so the fit is mixed, varied downloads, likes and dates) to the fake hub, ages the LLM list and reads it once; answers `{ added, total }` (the tab pages 50 at a time)',
    run: async (world, query) => {
      const n = countOf(query, 'n', 1500, { max: BIG_CATALOG_MAX });
      world.hf.add(bigGgufRepos(n));
      world.expireHubCache();
      const first = await world.client.llm.hubList({ filters: { memory: 'all' } });
      return { added: n, total: first.total };
    },
  },
  'llm/hold-download': {
    about: 'download the Gemma quant and hold its body at about 40 %',
    run: async (world) => {
      world.switches.heldLoras.add(`${GEMMA_REPO}/${LLM_GEMMA}`);
      await world.client.llm.download({ repo: GEMMA_REPO, path: LLM_GEMMA });
      await waitFor(async () => {
        const state = (await world.client.llm.hubDetail({ repo: GEMMA_REPO })).quants[0]?.state;
        return state?.state === 'downloading' && state.percent >= 30;
      }, 'the Gemma download to reach 30 %');
      return { ok: true };
    },
  },
  'llm/release-held': {
    about: 'cancel the held GGUF download and forget the hold',
    run: async (world) => {
      world.switches.heldLoras.clear();
      return world.client.llm.cancelDownload({
        repo: GEMMA_REPO,
        path: LLM_GEMMA,
      });
    },
  },
  'diffusion/hold-download': {
    about: 'download the red model (Dusk Giant) and hold its diffusion file at about 40 %',
    run: async (world) => {
      world.switches.heldModels.add(diffusionFileName(DUSK_MODEL));
      await world.client.models.download({ targets: [DUSK_MODEL] });
      await waitFor(async () => {
        const [dusk] = await world.client.models.files({ models: [DUSK_MODEL] });
        const percent = dusk?.files.find((file) => file.role === 'diffusion')?.download?.percent;
        return percent !== undefined && percent >= 30;
      }, 'the Dusk Giant download to reach 30 %');
      return { ok: true };
    },
  },
  'diffusion/release-held': RELEASE_HELD_MODELS,
  'diffusion/templates': {
    about:
      'publish the made-up templates index (the 13 shipped, four more that build, three that do not) and let the catalog refresh from it: new models with pictures and unbuilt rows with their reasons',
    run: async (world) => {
      world.templates.publish();
      world.templates.advance(2 * 60 * 60 * 1000);
      const page = await waitForPage(world, (items) =>
        items.some((item) => item.unbuilt !== undefined),
      );
      const unbuilt = page.filter((item) => item.unbuilt !== undefined);
      return { models: page.length - unbuilt.length, unbuilt: unbuilt.map((item) => item.id) };
    },
  },
});
