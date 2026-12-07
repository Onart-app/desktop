/**
 * The `memory` scene: the stub model's and Qwen's parts start out of memory and load slowly, the card is
 * a fake nvidia-smi on which the user's own Qwen server (`llama-server.exe`, 19 600 MB) and the desktop hold most of the
 * VRAM, and the studio's helper is its own llama-server on a fake machine. The `memory/*` presets move the running scene
 * into one state of the memory window each: loading, in RAM, in use, waiting, the LLM moving diffusion out, no room (from
 * other programs, from our helper, from RAM), stale, failed, the engine gone, the probe stale, auto mode, an agent's act.
 * Not reachable with the stub (it has no half-loaded part and releases at once): the split part and «вивантажується».
 */
import {
  cliAgentClient,
  LLM_GEMMA,
  putModelFiles,
  runStubJob,
  sandboxOf,
  shellClient,
  STUB,
  useStudioLlm,
  waitComplete,
  waitServer,
  webClient,
} from './scene-kit.ts';
import { waitHelperSettled } from '../llm-load.ts';
import { loadEngineObjectInfo } from '@onart/comfy-template';
import { loaderTableOf } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeHeldGraph } from '@onart/infra/testing';

import type { MemoryPart } from '@onart/contracts';
import type { Preset } from './presets.ts';
import type { World } from './world.ts';

/** The card: the user's Qwen server uses 19 600 MB and the desktop 576, so about 4,4 GB are free before Onart holds anything. */
const CARD_MB = 24_576;
const OTHERS_MB = 19_600 + 576;
/** The PC's RAM. */
const RAM_MB = 65_536;
/** How long a part takes to load: long enough to look at «читає з диска» and to press «Скасувати». */
const LOAD_MS = 1500;

/** The state the scene and `memory/reset` put the switches in. */
const resetSwitches = (world: World): void => {
  const { switches } = world;
  switches.gpuTotalMb = CARD_MB;
  switches.ramTotalMb = RAM_MB;
  switches.gpuOthers = { usedMb: OTHERS_MB, foreign: [{ pid: 4242, name: 'llama-server.exe' }] };
  switches.stubMemory = {
    onGpu: true,
    startAbsent: true,
    loadMs: LOAD_MS,
    failLoad: false,
    crashLoad: false,
  };
  switches.stubStepMs = 0;
  switches.gpuFails = false;
};

/** The stub model's diffusion part in a reading, or undefined while the studio does not list it. */
const stubPartOf = async (world: World): Promise<MemoryPart | undefined> =>
  (await world.client.memory.status({ models: [STUB] })).parts.find(
    (part) => part.role === 'diffusion' && part.models.includes(STUB),
  );

/** Waits until the stub's diffusion part satisfies `check`. */
const waitStub = (world: World, check: (part: MemoryPart) => boolean, what: string) =>
  waitFor(
    async () => {
      const part = await stubPartOf(world);
      return part !== undefined && check(part);
    },
    what,
    { limitMs: 30_000 },
  );

/** Asks `client` to load the stub model to VRAM and waits until its part reaches `state`. */
const loadStubUntil = async (
  world: World,
  client: World['client'],
  state: MemoryPart['state'],
  what: string,
): Promise<void> => {
  await client.memory.load({ targets: [{ model: STUB }], to: 'vram' });
  await waitStub(world, (part) => part.state === state, what);
};

/** Loads the stub model with the placement `to` (`auto` fits VRAM on this card) and waits until its part is there. */
const loadStub = async (world: World, to: 'vram' | 'ram' | 'auto'): Promise<void> => {
  const answer = await webClient(world).memory.load({ targets: [{ model: STUB }], to });
  if (answer.refused.length > 0) {
    throw new Error(`the stub model was refused: ${answer.refused[0]?.message ?? 'no reason'}`);
  }
  const place = to === 'ram' ? 'ram' : 'vram';
  await waitStub(
    world,
    (part) => part.state === 'loaded' && part.place === place,
    `the stub in ${place}`,
  );
};

/** Loads the helper (placement `auto`, as the switch does) and waits for its server. */
const loadLlm = async (world: World): Promise<void> => {
  await webClient(world).memory.load({ targets: [{ llm: true }], to: 'auto' });
  await waitServer(world, 'ready');
  // the server reads `ready` a moment before the table records the helper `loaded`: a load judged in the gap cannot park it
  await waitHelperSettled(world.client);
};

/** Asks for the helper or the stub model once more and answers what the window will show: the refusal with its room. */
const tryLoad = async (
  world: World,
  target: { llm: true } | { model: string } = { model: STUB },
) => ({
  load: await webClient(world).memory.load({ targets: [target], to: 'auto' }),
  status: await world.client.memory.status({ models: [STUB] }),
});

/** Submits one stub frame as the SPA: with the part absent it waits, with the part held it runs. */
const submitAsWeb = async (world: World) => {
  const project = await sandboxOf(world.client);
  const web = webClient(world);
  const thread = await web.threads.ensure({ projectId: project.id, slug: 'memory' });
  return web.generate.submit({
    projectId: project.id,
    threadId: thread.id,
    model: STUB,
    mode: 'pattern',
    profile: 'sketch',
    prompt: 'a coin that waits for its model',
    seeds: [7],
    force: true,
  });
};

/**
 * Brings the scene back to nothing held: the queue cleared, the running frame and the loads in flight cancelled, then every
 * part and the helper unloaded, waiting until each part has left (a failed one stays failed, as it would for the user).
 */
const emptyMemory = async (world: World): Promise<void> => {
  const { client } = world;
  // clearing the queue is the user's (an agent may not), so the scene does it as the SPA
  await webClient(world).queue.clear();
  const { running } = await client.queue.status();
  if (running !== null) {
    await client.jobs.cancel({ id: running });
  }
  const reading = await client.memory.status({ models: [STUB] });
  for (const part of reading.parts.filter((one) => ['waiting', 'loading'].includes(one.state))) {
    await client.memory.cancel({ key: part.key });
  }
  await waitFor(
    async () => {
      const now = await client.memory.status({ models: [STUB] });
      return now.parts.every((one) => !['waiting', 'loading', 'offloading'].includes(one.state));
    },
    'the loads to end',
    { limitMs: 30_000 },
  );
  await client.memory.unload({ targets: 'all', to: 'none' });
  await waitNoneHeld(world);
  // a failed load, a refusal and the engine's exit stay on their part until the next load of it: one load to RAM and out clears them
  const marked = (await client.memory.status({ models: [STUB] })).parts.filter(
    (one) => one.state === 'failed' || one.room !== undefined || one.cause?.kind === 'engine-exit',
  );
  if (marked.length > 0) {
    const targets = marked.map((one) => ({ part: one.key }));
    await client.memory.load({ targets, to: 'ram' });
    await waitFor(
      async () =>
        (await client.memory.status({ models: [STUB] })).parts
          .filter((one) => marked.some((was) => was.key === one.key))
          .every((one) => one.state === 'loaded'),
      'the marked parts to load',
      { limitMs: 30_000 },
    );
    await client.memory.unload({ targets, to: 'none' });
    await waitNoneHeld(world);
  }
};

/** Waits until no part is held or moving (a failed one counts as gone: it holds nothing). */
const waitNoneHeld = (world: World) =>
  waitFor(
    async () =>
      (await world.client.memory.status({ models: [STUB] })).parts.every(
        (one) => one.state === 'absent' || one.state === 'failed',
      ),
    'every part to leave memory',
    { limitMs: 30_000 },
  );

/** The helper must be the studio's own with a model chosen: the presets that load it would wait for a state that never comes. */
const needsHelper: NonNullable<Preset['needs']> = async (world) => {
  const server = await world.client.llm.server();
  return server.source === 'studio' && server.state !== 'no-model'
    ? undefined
    : `the helper is not the studio's own with a model chosen (source ${server.source}, state ${server.state}): run \`llm/ready\` or \`memory/reset\` first`;
};

/** A part must be in memory for a countdown to show. */
const needsLoadedPart: NonNullable<Preset['needs']> = async (world) =>
  (await world.client.memory.status({ models: [STUB] })).parts.some(
    (part) => part.state === 'loaded',
  )
    ? undefined
    : 'no part is loaded, so no countdown would show: run `memory/loaded` or `memory/llm-ready` first';

/** A preset that acts, then answers the memory window's reading (`memory.status` of the stub model). */
const readingAfter = (
  about: string,
  act: (world: World, query: URLSearchParams) => Promise<unknown>,
  needs?: Preset['needs'],
): Preset => ({
  about,
  ...(needs === undefined ? {} : { needs }),
  run: async (world, query) => {
    await act(world, query);
    return world.client.memory.status({ models: [STUB] });
  },
});

/** `?off=1` puts a toggle back. */
const off = (query: URLSearchParams): boolean => query.get('off') === '1';

/** Prepares the `memory` scene. */
export const memoryScene = async (world: World): Promise<void> => {
  await useStudioLlm(world);
  resetSwitches(world);
  // the chosen files are on disk, so a load of a whole model (`onart load`) passes the files guard as the window's does
  putModelFiles(world);
  await waitComplete(world);
  // as the SPA does when it opens: it names the model of its panel, so the window lists its parts
  await world.client.memory.status({ models: [STUB] });
};

/**
 * The presets of the model memory (spread into `PRESETS`): `queue/model-loaded` and `stub/slow` work in any scene, the
 * `memory/*` ones in the `memory` scene.
 */
export const MEMORY_PRESETS: Readonly<Record<string, Preset>> = {
  'queue/model-loaded': readingAfter(
    'load the stub model and run one stub job, so it is in memory; `system.free` unloads it, the same preset loads it again',
    async (world) => {
      // The stub's parts come back only by a load once freed: the preset loads them, then runs the job.
      await webClient(world).memory.load({ targets: [{ model: STUB }], to: 'vram' });
      await runStubJob(world);
    },
  ),
  'stub/slow': {
    about:
      'the stub engine pauses `?ms=` (default 2500) per phase and step, so tiles stay pending; `?ms=0` is instant',
    run: (world, query) => {
      world.switches.stubStepMs = Number(query.get('ms') ?? 2500);
      return Promise.resolve({ stubStepMs: world.switches.stubStepMs });
    },
  },
  'memory/reset': readingAfter(
    'the scene as it started, from any scene: the model and helper files on disk, nothing loaded (every part and the helper unloaded, the engine stopped), the card as at rest, no failure armed, manual mode, idle 10 and 30 minutes',
    async (world) => {
      resetSwitches(world);
      // as the scene starts: a scene that never put the model files (`diffusion`) has none to load
      putModelFiles(world);
      await waitComplete(world);
      await emptyMemory(world);
      await shellClient(world).settings.set({
        memory: {
          autoLoad: { diffusion: false, llm: false, aux: false },
          idleToRamMinutes: 10,
          idleOutMinutes: 30,
        },
      });
      // the helper's file must be on disk before the settings can name it as the active model
      await useStudioLlm(world);
    },
  ),
  'memory/loading': readingAfter(
    'the stub model starts to load to VRAM and takes 8 s (the row reads «читає з диска» with the cancel button); the queue and what was in memory are cleared first, so frames waiting or running do not hold it; `memory/reset` brings the usual pace back',
    async (world) => {
      // a frame that waits or runs, or a part already loaded, would keep the load from ever showing «loading»
      await emptyMemory(world);
      world.switches.stubMemory.loadMs = 8000;
      await loadStubUntil(world, webClient(world), 'loading', 'the stub to start loading');
    },
  ),
  'memory/loaded': readingAfter(
    'the stub model is loaded to VRAM by the user (the SPA), so its row carries no agent mark',
    async (world) => {
      await loadStub(world, 'vram');
    },
  ),
  'memory/ram': readingAfter('the stub model is loaded to RAM only', async (world) => {
    await loadStub(world, 'ram');
  }),
  'memory/in-use': readingAfter(
    'the stub model is loaded and a slow frame (4 s a step) runs on it: its row is in use, «Вивантажити» is disabled',
    async (world) => {
      await loadStub(world, 'vram');
      world.switches.stubStepMs = 4000;
      await submitAsWeb(world);
      await waitStub(world, (part) => part.use !== null, 'the frame to take the part');
    },
  ),
  'memory/waiting-model': {
    about:
      'a frame is submitted as the SPA with the stub model not in memory: the job waits for its model and the result carries the offer',
    run: submitAsWeb,
  },
  'memory/llm-ready': readingAfter(
    'the helper is loaded: its row reads «у VRAM» with the measured size',
    async (world) => {
      await loadLlm(world);
    },
    needsHelper,
  ),
  'memory/llm-moves-diffusion': readingAfter(
    'the stub model is in VRAM (placement «Авто»), the card is nearly full, and the helper loads: the model steps to RAM first (cause «місце для асистента»)',
    async (world) => {
      await loadStub(world, 'auto');
      // 252 MB free with the part in VRAM, 1276 MB once it has left: the helper's ≈ 800 MB fit only after the offload
      world.switches.gpuOthers = {
        ...(world.switches.gpuOthers ?? { foreign: [] }),
        usedMb: 23_300,
      };
      await loadLlm(world);
    },
    needsHelper,
  ),
  'memory/no-room-others': {
    needs: needsHelper,
    about:
      'other programs hold the card (24,3 GB used, `llama-server.exe` named): the helper is refused with the numbers and the names; an engine model placed «Авто» is never refused for VRAM (it would sit in RAM)',
    run: async (world) => {
      world.switches.gpuOthers = {
        ...(world.switches.gpuOthers ?? { foreign: [] }),
        usedMb: 24_300,
      };
      return tryLoad(world, { llm: true });
    },
  },
  'memory/helper-parked': readingAfter(
    'the helper is loaded («Авто») on a nearly full card and the stub model is placed «У VRAM»: the helper is parked (cause «місце для моделі»), its row reads «Авто» with «повернеться з викликом»',
    async (world) => {
      await loadLlm(world);
      world.switches.gpuOthers = {
        ...(world.switches.gpuOthers ?? { foreign: [] }),
        usedMb: 22_400,
      };
      await webClient(world).memory.load({ targets: [{ model: STUB }], to: 'vram' });
      await waitFor(
        async () =>
          (await world.client.memory.status({ models: [STUB] })).parts.some(
            (part) => part.role === 'llm' && part.parked,
          ),
        'the helper to be parked',
        { limitMs: 30_000 },
      );
    },
    needsHelper,
  ),
  'memory/no-room-ram': {
    about:
      'the PC has 3 GB of RAM: the stub model is refused for lack of RAM, whatever its placement',
    run: async (world) => {
      world.switches.ramTotalMb = 3000;
      return tryLoad(world);
    },
  },
  'memory/short-ram': readingAfter(
    'the PC has 3 GB of RAM and nothing was pressed: the status already says a load of the stub model finds no room (`fit`), so its controls are refused with the reason',
    (world) => {
      world.switches.ramTotalMb = 3000;
      return Promise.resolve();
    },
  ),
  'memory/llm-stale': readingAfter(
    'the helper runs and the settings now name the Gemma: its row reads «змінено налаштування» with «Перезавантажити»',
    async (world) => {
      await loadLlm(world);
      await world.client.settings.set({ llm: { local: { active: LLM_GEMMA } } });
      await waitFor(
        async () => (await world.client.llm.server()).stale === true,
        'the helper to read stale',
      );
    },
    needsHelper,
  ),
  'memory/load-fails': {
    about:
      'the next load fails with an out-of-memory error: the stub model reads failed with its reason (`?off=1` disarms)',
    run: async (world, query) => {
      world.switches.stubMemory.failLoad = !off(query);
      if (off(query)) {
        return { failLoad: false };
      }
      await loadStubUntil(world, world.client, 'failed', 'the load to fail');
      return world.client.memory.status({ models: [STUB] });
    },
  },
  'memory/engine-exit': readingAfter(
    'the stub model is loaded and two frames wait for it behind a paused queue, then the engine crashes while another part loads: every part is gone with cause «збій рушія» and the alert row says «2 кадри чекають» with «Завантажити потрібне»',
    async (world) => {
      await loadStub(world, 'vram');
      // the frames are queued, not run: the crash takes the part away from jobs that need it (the alert row)
      await world.client.queue.pause();
      await submitAsWeb(world);
      await submitAsWeb(world);
      world.switches.stubMemory.crashLoad = true;
      await world.client.memory.load({ targets: [{ postprocess: 'upscale-2048' }], to: 'vram' });
      await waitStub(world, (part) => part.state === 'absent', 'the parts to leave memory');
      world.switches.stubMemory.crashLoad = false;
      await world.client.queue.resume();
    },
  ),
  'memory/probe-stale': readingAfter(
    'nvidia-smi fails: the reading is not fresh («дані застаріли»); `?off=1` brings the card back',
    async (world, query) => {
      const stale = !off(query);
      world.switches.gpuFails = stale;
      await waitFor(
        async () => (await world.client.memory.status({ models: [STUB] })).fresh === !stale,
        stale ? 'the reading to go stale' : 'the reading to be fresh',
      );
    },
  ),
  'memory/auto': readingAfter(
    'auto mode on for all three types (diffusion, language models, extra models); `?off=1` puts manual mode back',
    async (world, query) => {
      const on = !off(query);
      await shellClient(world).settings.set({
        memory: { autoLoad: { diffusion: on, llm: on, aux: on } },
      });
    },
  ),
  'memory/idle-soon': readingAfter(
    'the idle deadlines are 1 and 2 minutes: a loaded part shows its countdown and leaves VRAM, then memory',
    async (world) => {
      await shellClient(world).settings.set({ memory: { idleToRamMinutes: 1, idleOutMinutes: 2 } });
    },
    needsLoadedPart,
  ),
  'memory/control-net': readingAfter(
    'a ControlNet sits in RAM, held by the engine for a graph no model of the panel names: its row has the role of its loader (`controlNet`), the generic icon and a name from its file',
    async (world) => {
      const loaders = loaderTableOf(await loadEngineObjectInfo());
      const part = makeHeldGraph(loaders).heldPartOf('ControlNetLoader', {
        control_net_name: 'canny-sdxl.safetensors',
      });
      const comfy = world.ours.engines.find((engine) => engine.kind === 'comfy');
      await comfy?.hold?.(part === undefined ? [] : [part], 'ram', new AbortController().signal);
    },
  ),
  'memory/agent-load': readingAfter(
    'an agent (`agent:Hands`) loads the stub model with `onart load`: the row shows the terminal icon and the agent’s name',
    async (world) => {
      await loadStubUntil(
        world,
        cliAgentClient(world, 'agent:Hands'),
        'loaded',
        'the agent’s load',
      );
    },
  ),
};
