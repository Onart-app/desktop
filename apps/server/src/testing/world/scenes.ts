/**
 * The scenes: the state a world's studio starts in. A scene is a sequence of the same typed-client calls the SPA makes
 * (and files put on disk the way the user would drop them), so what is shown is what the studio really reports.
 * `empty` is the fresh studio; `models`, `loras` and `params` are review scenes;
 * `gallery` holds projects, threads and frames; `llm` is the studio's own LLM; `agent` is the «Агент» section: the MCP switch on and a call log; `diffusion` is the «Дифузія» catalog: five made-up models in every tier on a 12 GB GPU; `local` is model files dropped into the folders (a whole one, a bare one, one of no family, a part; the shipped entries as families); `hub-diffusion` is the Hugging Face door of «Моделі зображень» over a fake Hugging Face of image repos (what runs, what can be chosen, a gated one, and for a search what cannot run); `sealed` is the anonymous session and a normal project both at work; `memory` is the model memory: the stub's parts start out of memory on a 24 GB card the user's Qwen server mostly fills. Presets (`presets.ts`) flip a running scene's states.
 */
import { qwenHeader, stubHeader } from '../lora-headers.ts';
import { galleryScene } from './gallery-scene.ts';
import { hubDiffusionScene } from './hub-diffusion-scene.ts';
import { HUB_DIFFUSION_SEED } from './hub-diffusion-seed.ts';
import { LOCAL_SEED, localScene } from './local-scene.ts';
import { cloudScene } from './cloud-scene.ts';
import { memoryScene } from './memory-scene.ts';
import { SEALED_STEP_MS, sealedScene } from './sealed-scene.ts';
import { catalogOnlyScene, cleanPcScene } from './models-scenes.ts';
import { DOWNLOADED_REPO, HELD_PATH, HELD_REPO } from './hub-repos.ts';
import { GEMMA_REPO, OTHER_REPO, QWEN_REPO } from '../fake-hf-gguf.ts';
import {
  dropLora,
  filledList,
  holdAndDownload,
  installFromHub,
  installGguf,
  putModelFiles,
  QWEN,
  seedAgentCalls,
  shellClient,
  STUB,
  useStudioLlm,
  waitComplete,
} from './scene-kit.ts';
import { waitFor } from '@onart/contracts/testing';

import type { TemplateEntry } from '@onart/contracts';
import type { World } from './world.ts';

/** Every scene by name. */
export const SCENES = [
  'empty',
  'models',
  'loras',
  'params',
  'gallery',
  'llm',
  'agent',
  'diffusion',
  'memory',
  'clean-pc',
  'catalog-only',
  'cloud',
  'sealed',
  'local',
  'hub-diffusion',
] as const;
/** A scene name. */
export type Scene = (typeof SCENES)[number];

/** True when `name` is a scene. */
export const isScene = (name: string | undefined): name is Scene =>
  SCENES.some((scene) => scene === name);

/** The models scene: the chosen files present, plus the non-chosen BF16 diffusion and encoder (the «Також на диску» line). */
const modelsScene = async (world: World): Promise<void> => {
  putModelFiles(world, ['qwen_image_2.1_bf16.safetensors', 'qwen3vl_8b_bf16.safetensors']);
  await waitComplete(world);
};

/** The loras scene: a filled hub list, one repo downloaded, one held at 40 %, three hand-dropped LoRAs (one made for a model with more blocks: judged not fitting). */
const lorasScene = async (world: World): Promise<void> => {
  putModelFiles(world);
  dropLora(world, 'handmade-watercolor.safetensors', qwenHeader());
  dropLora(
    world,
    'handmade-film-look.safetensors',
    qwenHeader({ metadata: { 'modelspec.trigger_phrase': 'filmlook, 35mm, halation' } }),
  );
  dropLora(world, 'handmade-old-model.safetensors', qwenHeader({ blocks: 60, inDim: 3072 }));
  await filledList(world, QWEN);
  await installFromHub(world, QWEN, DOWNLOADED_REPO, 'qwen-ink.safetensors');
  await holdAndDownload(world, QWEN, HELD_REPO, HELD_PATH);
};

/** The trigger words of the params scene's LoRAs: five or more, one long phrase (a comma would split it), none. */
const WORDS = {
  many: ['portrait', 'soft rim light', 'golden hour', 'bokeh', 'film grain', 'warm tones'],
  phrase: [
    'a hand painted illustration in the style of a vintage travel poster with flat colours and bold shapes and visible paper texture',
  ],
} as const;

/** The params scene: LoRAs with trigger words for both models, two saved prompts, the stub as the CPU model. */
const paramsScene = async (world: World): Promise<void> => {
  putModelFiles(world);
  for (const [prefix, header] of [
    ['', qwenHeader()],
    ['stub-', stubHeader()],
  ] as const) {
    dropLora(world, `${prefix}portrait-glow.safetensors`, header);
    dropLora(world, `${prefix}poster-illustration.safetensors`, header);
    dropLora(world, `${prefix}plain-style.safetensors`, header);
  }
  for (const model of [QWEN, STUB]) {
    await world.client.loras.list({ model });
  }
  for (const prefix of ['', 'stub-']) {
    await world.client.loras.setTriggerWords({
      name: `${prefix}portrait-glow.safetensors`,
      triggerWords: [...WORDS.many],
    });
    await world.client.loras.setTriggerWords({
      name: `${prefix}poster-illustration.safetensors`,
      triggerWords: [...WORDS.phrase],
    });
  }
  await filledList(world, STUB);
  await installFromHub(world, STUB, 'acme/stub-style', 'stub-style.safetensors');
  await filledList(world, QWEN);
  await installFromHub(world, QWEN, DOWNLOADED_REPO, 'qwen-ink.safetensors');
  await world.client.presets.save({
    kind: 'prompt',
    text: 'a lighthouse on a cliff at golden hour, painterly, wide shot, soft haze over the water',
  });
  await world.client.presets.save({
    kind: 'prompt',
    text: 'portrait of an old fisherman, weathered face, 85mm, shallow depth of field, overcast light',
  });
  await waitComplete(world);
};

/**
 * The llm scene: the helper is the studio's own llama-server on a fake machine — a hand-placed Qwen with its
 * projector and a Gemma installed, plus Tiny Chat and its vision file, which the studio downloaded itself (they have an origin: the ones whose «Видалити» is
 * allowed), a 12 GB GPU, the catalog filled (sizes, vision, the fit marks). The server sleeps; the
 * `llm/*` presets move it to ready, failed, no-model or external.
 */
const llmScene = async (world: World): Promise<void> => {
  await useStudioLlm(world);
  await waitFor(async () => {
    const { items } = await world.client.llm.hubList({});
    return [QWEN_REPO, GEMMA_REPO].every(
      (repo) => items.find((item) => item.repo === repo)?.recommended !== undefined,
    );
  }, 'the LLM catalog to fill');
  await installGguf(world, OTHER_REPO, 'Tiny-Chat-Q4_K_M.gguf');
};

/**
 * The agent scene: the MCP switch is on and listening (a fake machine: nothing spawns), and the call log holds calls
 * of both doors — an MCP agent and a CLI agent with several procedures each, a failed one, a REST caller and a call that made
 * a turn — made with the same headers the CLI and the MCP server send. The `agent/*` presets move the server and add calls.
 */
const agentScene = async (world: World): Promise<void> => {
  await shellClient(world).settings.set({ agent: { mcp: { enabled: true } } });
  await waitFor(
    async () => (await world.client.agent.status()).state === 'listening',
    'the MCP server',
  );
  await seedAgentCalls(world);
};

/**
 * The diffusion scene: a 12 GB GPU and 64 GB of RAM, so the five made-up models sit in their tiers (Aurora and
 * Borealis green — Borealis's BF16 is yellow, so it loads its FP8 —, Cirrus yellow, Dusk red, Ember green with a restricted
 * licence), and Aurora downloaded in full. Borealis shares Aurora's text encoder and VAE, so it reads partial. The
 * `diffusion/*` presets hold a download and let it go.
 */
const diffusionScene = async (world: World): Promise<void> => {
  world.switches.gpuTotalMb = 12_288;
  world.switches.ramTotalMb = 65_536;
  await world.client.models.download({ targets: ['world-aurora'] });
  await waitFor(async () => {
    const { items } = await world.client.models.catalog({ filters: { memory: 'all' } });
    return items.find((item) => item.id === 'world-aurora')?.installed === 'complete';
  }, 'Aurora Sketch to download');
};

const PREPARE: Readonly<Record<Scene, (world: World) => Promise<void>>> = {
  empty: () => Promise.resolve(),
  models: modelsScene,
  loras: lorasScene,
  params: paramsScene,
  gallery: galleryScene,
  llm: llmScene,
  agent: agentScene,
  diffusion: diffusionScene,
  memory: memoryScene,
  'clean-pc': cleanPcScene,
  'catalog-only': catalogOnlyScene,
  cloud: cloudScene,
  sealed: sealedScene,
  local: localScene,
  'hub-diffusion': hubDiffusionScene,
};

/** Whether a scene is a PC with no stub, as an installed app is: its studio starts without it. */
export const sceneHasNoStub = (scene: Scene): boolean =>
  scene === 'clean-pc' || scene === 'catalog-only' || scene === 'cloud';

/** The entries a scene's catalog of templates starts from: the model files of his own are matched to families among them; the other scenes start empty. */
export const sceneSeed = (scene: Scene): readonly TemplateEntry[] =>
  scene === 'local' ? LOCAL_SEED : scene === 'hub-diffusion' ? HUB_DIFFUSION_SEED : [];

/** Puts the world in a scene's starting state. */
export const prepare = (world: World, scene: Scene): Promise<void> => PREPARE[scene](world);

/** The stub engine's pace for a scene: slow in `params` (tiles stay pending to look at) and in `sealed` (both sides hold work), instant elsewhere. */
export const defaultStubStepMs = (scene: Scene): number =>
  scene === 'params' ? 2500 : scene === 'sealed' ? SEALED_STEP_MS : 0;
