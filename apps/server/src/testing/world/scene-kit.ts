/**
 * The building blocks of the scenes and presets: waiting, putting model files and LoRA files on disk, and driving the
 * hub through the typed client (the same calls the SPA makes). Nothing here knows a scene by name.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  AGENT_HEADER,
  CALL_HEADER,
  CLIENT_HEADER,
  SHELL_CLIENT_NAME,
  HUB_PAGE,
  TERMINAL_JOB_STATES,
  callHeader,
  variantFileName,
} from '@onart/contracts';
import { SANDBOX_SLUG } from '@onart/core';
import { safe } from '@orpc/client';

import { waitFor } from '@onart/contracts/testing';
import { gemmaQ4Bytes, qwenProjectorBytes, qwenQ6Bytes } from '../fake-hf-gguf.ts';
import { safetensorsBytes } from '../safetensors.ts';
import { clientFor } from '../studio-world.ts';

import type { FrameId, GenerationRequest, ProjectId, TurnId } from '@onart/contracts';
import type { Preset } from './presets.ts';
import type { World } from './world.ts';
import type { Client } from '../studio-world.ts';

export const QWEN = 'qwen-image-2.1';
export const STUB = 'stub';

/** `waitFor` at the scene's own step: the downloads, the hashing and the filler write in steps of about 50 ms. */
const sceneWait = (check: () => boolean | Promise<boolean>, what: string): Promise<void> =>
  waitFor(check, what, { stepMs: 50 });

/** The file names of the default variant of every role of the Qwen manifest. */
const defaultNames = (world: World): string[] =>
  Object.values(world.manifest.sources ?? {}).flatMap((entry) =>
    entry.variants.filter((variant) => variant.id === entry.default).map(variantFileName),
  );

/** The post-processing files (Remacri, the cut-out checkpoint). */
const POST_NAMES = ['4x_foolhardy_Remacri.pth', 'ckpt_base.pth'];

/** Puts files on disk: the defaults of every role and the post-processing models, plus `extra` names. */
export const putModelFiles = (world: World, extra: readonly string[] = []): void => {
  for (const name of [...defaultNames(world), ...POST_NAMES, ...extra]) {
    world.setModelFile(name, true);
  }
};

/** The Qwen target of `models.files`. */
export const qwenFiles = async (world: World) =>
  (await world.client.models.files()).find((target) => target.id === QWEN);

/** Waits until the catalog has judged every file of the Qwen target and the chosen ones read present. */
export const waitComplete = (world: World): Promise<void> =>
  sceneWait(
    async () => (await qwenFiles(world))?.complete === true,
    'the chosen model files to read present',
  );

/** Writes a LoRA file into the drop folder (a hand-dropped LoRA: no origin). */
export const dropLora = (world: World, name: string, header: unknown, filler = 'drop'): void => {
  const file = join(world.lorasDir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, safetensorsBytes(header, filler.repeat(20_000)));
};

/** Waits until the hub list of `model` is filled (every shown repo has its files) and answers it. */
export const filledList = async (world: World, model: string) => {
  let latest = await world.client.loras.hubList({ model, limit: HUB_PAGE.max });
  await sceneWait(async () => {
    latest = await world.client.loras.hubList({ model, limit: HUB_PAGE.max });
    return (
      latest.items.length > 0 &&
      latest.items.every((item) => item.files !== undefined || item.local !== undefined)
    );
  }, `the hub list of ${model} to fill`);
  return latest;
};

/** The state of one LoRA file in the hub list. */
const fileState = async (world: World, model: string, repo: string, path: string) =>
  (await world.client.loras.hubList({ model, limit: HUB_PAGE.max })).items
    .find((item) => item.repo === repo)
    ?.files?.find((file) => file.path === path)?.state;

/** Downloads a hub file and waits until it is in the catalog. */
export const installFromHub = async (world: World, model: string, repo: string, path: string) => {
  await world.client.loras.download({ model, repo, path });
  await sceneWait(
    async () => (await fileState(world, model, repo, path))?.state === 'present',
    `${repo} to download`,
  );
};

/** Holds a LoRA file at about 40 % and starts its download (from a filled hub list, as the SPA does). */
export const holdAndDownload = async (world: World, model: string, repo: string, path: string) => {
  await filledList(world, model);
  world.switches.heldLoras.add(`${repo}/${path}`);
  await world.client.loras.download({ model, repo, path });
  await sceneWait(async () => {
    const state = await fileState(world, model, repo, path);
    return state?.state === 'downloading' && state.percent >= 30;
  }, `${repo} to reach 30 %`);
};

/** The id of the hand-placed Qwen of the «LLM» section (what `llm.local.active` stores). */
const LLM_QWEN = 'Qwen3.5-4B-Q6_K.gguf';
/** The id of the Gemma placed beside it. */
export const LLM_GEMMA = 'gemma-4-E4B-it-Q4_K_M.gguf';

/** Writes a model file of the «LLM» section under `models\llm`, unless it is there already. */
const putLlmFile = (world: World, name: string, bytes: Buffer): void => {
  const file = join(world.modelsHome, 'llm', name);
  mkdirSync(dirname(file), { recursive: true });
  if (!existsSync(file)) {
    writeFileSync(file, bytes);
  }
};

/**
 * Makes the helper the studio's own: the user's hand-placed Qwen with its projector and a Gemma beside them in
 * `models\llm`, a 12 GB GPU for the fit marks, and `llm.source` `studio` with the Qwen active. The server stays asleep
 * (it starts with the first call or a preset); idempotent.
 */
export const useStudioLlm = async (world: World): Promise<void> => {
  putLlmFile(world, LLM_QWEN, qwenQ6Bytes());
  putLlmFile(world, 'mmproj-F16.gguf', qwenProjectorBytes());
  putLlmFile(world, LLM_GEMMA, gemmaQ4Bytes());
  world.switches.gpuTotalMb ??= 12_288;
  await world.client.settings.set({ llm: { source: 'studio', local: { active: LLM_QWEN } } });
};

/** Downloads a GGUF from the fake hub and waits until it is an installed model of «LLM» (one the studio fetched: it has an origin). */
export const installGguf = async (world: World, repo: string, path: string): Promise<void> => {
  await world.client.llm.download({ repo, path });
  await sceneWait(
    async () =>
      (await world.client.llm.installed()).models.some((model) => model.origin?.repo === repo),
    `${repo} to download`,
  );
};

/** Waits until `llm.server` reads `state`. */
export const waitServer = (world: World, state: string): Promise<void> =>
  sceneWait(
    async () => (await world.client.llm.server()).state === state,
    `the helper's server to read ${state}`,
  );

/**
 * Puts the helper out of memory, as the SPA's row does: a start in flight holds the GPU lane, so the «Скасувати» on its
 * loading row ends it («Вивантажити» would wait behind it); then waits until the server reads `stopped`. The state a preset that
 * starts the helper must begin from: a start still in flight (`llm/loading`) would otherwise take the next start's place.
 */
export const bringToStopped = async (world: World): Promise<void> => {
  const web = webClient(world);
  const row = (await web.memory.status({})).parts.find((part) => part.role === 'llm');
  if (row !== undefined && ['waiting', 'loading'].includes(row.state)) {
    await web.memory.cancel({ key: row.key });
  } else {
    await web.memory.unload({ targets: [{ llm: true }], to: 'none' });
  }
  await waitServer(world, 'stopped');
};

/**
 * Ends a helper start that is in flight (`llm/loading`) and leaves every other state as it is: the next start of a preset would
 * otherwise wait behind it for ever.
 */
export const endStartInFlight = async (world: World): Promise<void> => {
  if ((await world.client.llm.server()).state === 'starting') {
    await bringToStopped(world);
  }
};

/** Waits until the helper's row in the memory window reads `state` (it follows the server's state a moment later). */
const waitHelperRow = (world: World, state: string): Promise<void> =>
  sceneWait(
    async () =>
      (await world.client.memory.status({})).parts.find((part) => part.role === 'llm')?.state ===
      state,
    `the helper's memory row to read ${state}`,
  );

/**
 * A preset that puts the studio's own helper server in `state`: it makes the helper the studio's, `arm` does the one act that
 * brings the state about, and the answer is the server's reading once it is there. With `row` it also waits for the helper's
 * memory row to read that state, so a test never sees the row a step behind the server.
 */
export const llmServerPreset = (
  about: string,
  state: string,
  arm: (world: World) => Promise<unknown>,
  row?: string,
): Preset => ({
  about,
  run: async (world) => {
    await useStudioLlm(world);
    await arm(world);
    await waitServer(world, state);
    if (row !== undefined) {
      await waitHelperRow(world, row);
    }
    return world.client.llm.server();
  },
});

/** The sandbox project (the studio makes it on its first start). */
export const sandboxOf = async (client: Client) => {
  const project = (await client.projects.list()).find((one) => one.slug === SANDBOX_SLUG);
  if (project === undefined) {
    throw new Error('the studio has no sandbox project');
  }
  return project;
};

/** Waits until every job of the turn has ended. */
export const turnEnded = (world: World, turnId: TurnId): Promise<void> =>
  sceneWait(async () => {
    const jobs = await world.client.jobs.list({ turnId });
    return jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state));
  }, `the jobs of ${turnId} to end`);

/** Submits one turn, waits for every job of it to end and answers its frame ids, oldest first. */
export const submitTurn = async (world: World, request: GenerationRequest): Promise<FrameId[]> => {
  const { turnId } = await world.client.generate.submit(request);
  await turnEnded(world, turnId);
  const { items } = await world.client.frames.list({ turnId });
  return items.map((frame) => frame.id).reverse();
};

/** Seeds per turn of {@link addFrames}. */
const FRAMES_PER_TURN = 16;

/**
 * Adds `count` stub frames to the project, in turns of {@link FRAMES_PER_TURN} seeds over four aspects, into the thread
 * `thread`, and waits for each turn to end.
 */
export const addFrames = async (
  world: World,
  project: { readonly id: ProjectId },
  thread: string,
  count: number,
): Promise<void> => {
  const ensured = await world.client.threads.ensure({ projectId: project.id, slug: thread });
  const base = Date.now() % 1_000_000;
  for (let from = 0; from < count; from += FRAMES_PER_TURN) {
    const seeds = Array.from(
      { length: Math.min(FRAMES_PER_TURN, count - from) },
      (_, index) => base + from + index,
    );
    const { turnId } = await world.client.generate.submit({
      projectId: project.id,
      threadId: ensured.id,
      model: STUB,
      mode: 'pattern',
      profile: 'sketch',
      aspect: ['1:1', '4:5', '16:9', '3:2'][(from / FRAMES_PER_TURN) % 4] ?? '1:1',
      prompt: `${thread} turn ${String(from / FRAMES_PER_TURN)}, a seeded stub picture`,
      seeds,
    });
    await turnEnded(world, turnId);
  }
};

/**
 * Runs one stub job in the sandbox and waits for it to end: the scheduler then believes the stub model is in VRAM
 * (`queue.status.loaded`), the «model loaded» state the top bar's toggle shows. `force` makes it a fresh run
 * even when an earlier frame answers the same parameters, so the model is loaded again after a `system.free`.
 */
export const runStubJob = async (world: World): Promise<void> => {
  const project = await sandboxOf(world.client);
  const thread = await world.client.threads.ensure({ projectId: project.id, slug: 'loaded' });
  const { turnId } = await world.client.generate.submit({
    projectId: project.id,
    threadId: thread.id,
    model: STUB,
    mode: 'pattern',
    profile: 'sketch',
    prompt: 'a coin that loads the model',
    seeds: [7],
    force: true,
  });
  await turnEnded(world, turnId);
};

/** Who is calling and in the middle of which call: what the CLI or the MCP server puts in its headers. */
interface AgentCaller {
  readonly channel: 'mcp' | 'cli';
  /** `x-onart-agent`; none = the log falls back to the client name. */
  readonly agent?: string;
  readonly action: string;
  readonly uuid: string;
}

/** A client of the world's studio that speaks as the agent `who`: every call it makes belongs to the one agent call. */
const asAgent = (world: World, who: AgentCaller): Client =>
  clientFor(world.studio.url, {
    [CLIENT_HEADER]: who.channel,
    ...(who.agent === undefined ? {} : { [AGENT_HEADER]: who.agent }),
    [CALL_HEADER]: callHeader({ channel: who.channel, action: who.action, uuid: who.uuid }),
  });

/**
 * A client of the world's studio that speaks as the studio's own shell, whose calls the call log does not take for an agent's
 * (the world's own client is an agent: its calls are logged as `cli` rows). The agent scene seeds the log with this one.
 */
export const shellClient = (world: World): Client =>
  clientFor(world.studio.url, { [CLIENT_HEADER]: SHELL_CLIENT_NAME });

/** A client of the world's studio that speaks as the SPA (`web`): a submit it makes waits for a model that is not in memory. */
export const webClient = (world: World): Client => clientFor(world.studio.url);

/** A client that speaks as the CLI agent `who` (`x-onart-agent`): the cause of its memory acts names it. */
export const cliAgentClient = (world: World, who: string): Client =>
  clientFor(world.studio.url, { [CLIENT_HEADER]: 'cli', [AGENT_HEADER]: who });

/** One call of an agent with a few cheap reads: a row of the call log with `reads` procedures. */
export const agentCall = async (world: World, who: AgentCaller, reads = 1): Promise<void> => {
  const agent = asAgent(world, who);
  for (let n = 0; n < reads; n += 1) {
    await agent.queue.status();
  }
};

/**
 * Fills the call log the way agents would: an MCP agent reads the studio and submits a stub job (a row with a turn),
 * a CLI agent polls a job (one row of several procedures), another CLI agent asks for a job that does not exist (`NOT_FOUND`),
 * and a REST caller with no call header (logged as `cli` under its client name).
 */
export const seedAgentCalls = async (world: World): Promise<void> => {
  const mcp = { channel: 'mcp', agent: 'agent:Onart' } as const;
  const cli = { channel: 'cli', agent: 'agent:Onart' } as const;
  const studio = asAgent(world, { ...mcp, action: 'studio', uuid: 'seed-studio-01' });
  await studio.system.status();
  await studio.queue.status();
  const shell = shellClient(world);
  const project = await sandboxOf(shell);
  const thread = await shell.threads.ensure({ projectId: project.id, slug: 'agent-calls' });
  const generate = asAgent(world, { ...mcp, action: 'generate.submit', uuid: 'seed-submit-02' });
  const { turnId } = await generate.generate.submit({
    projectId: project.id,
    threadId: thread.id,
    model: STUB,
    mode: 'pattern',
    profile: 'sketch',
    prompt: 'a lighthouse in the fog',
    seeds: [3],
  });
  await sceneWait(async () => {
    const jobs = await shell.jobs.list({ turnId });
    return jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state));
  }, `the jobs of ${turnId} to end`);
  await agentCall(world, { ...cli, action: 'run', uuid: 'seed-run-0003' }, 4);
  const missing = asAgent(world, {
    channel: 'cli',
    agent: 'agent:Other',
    action: 'jobs',
    uuid: 'seed-jobs-004',
  });
  await safe(missing.jobs.get({ id: 'job_0000000000' }));
  const rest = clientFor(world.studio.url, { [CLIENT_HEADER]: 'curl' });
  await rest.projects.list();
};
