/**
 * The presets of the states a live check could not reach before: the helper's start in flight and the helper
 * put back to sleep, and the download chain with a file running and others queued behind it. Each is a few calls the SPA
 * makes, so what a tester sees is what the studio really reports. The other helper states are `llm/ready`, `llm/failed` and
 * `llm/no-model` (`presets.ts`); a job waiting for its model is `memory/waiting-model` of the `memory` scene.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { diffusionFileName, DUSK_MODEL } from './diffusion-entries.ts';
import { HARDWARE_CLASSES } from '@onart/core/testing';

import { setHardware } from './hardware-presets.ts';
import { HUB_DIFFUSION_PRESETS } from './hub-diffusion-presets.ts';
import { HELD_PATH, HELD_REPO } from './hub-repos.ts';
import {
  addFrames,
  bringToStopped,
  holdAndDownload,
  llmServerPreset,
  QWEN,
  STUB,
  turnEnded,
  webClient,
} from './scene-kit.ts';
import { waitFor } from '@onart/contracts/testing';

import type { Preset } from './presets.ts';
import type { World } from './world.ts';

/** `/health` answers `loading` this many times: more polls than any check waits, so the start stays in flight. */
const LOADING_POLLS = 1_000_000;

/** What the top bar's «Завантаження» reads: the files on the download chain, the one running first. */
const downloadsOf = (world: World) => world.client.models.downloads();

/** True while the held LoRA is the file that runs. */
const heldRuns = async (world: World): Promise<boolean> =>
  (await downloadsOf(world)).downloads.some(
    (one) =>
      one.catalog === 'loras' &&
      one.repo === HELD_REPO &&
      one.path === HELD_PATH &&
      one.state === 'downloading' &&
      one.percent >= 30,
  );

/** The helper models of `downloads/helpers`: the preview decoder, held at about 40 %, and a checkpoint the model host does not have. */
const HELPER_HELD = 'preview-decoder:taeqi2_1_decoder.pth';
const HELPER_HELD_FILE = 'taeqi2_1_decoder.pth';
const HELPER_FAILING = 'cutout:ckpt_fast.pth';

/** The made-up model whose download the `downloads/ended` preset lets fail. */
const FAILING_MODEL = 'world-ember';

/** `loras/release-held`: cancel the held LoRA download and forget the hold. */
export const RELEASE_HELD_LORA: Preset = {
  about: 'cancel the held LoRA download and forget the hold',
  run: async (world) => {
    world.switches.heldLoras.clear();
    return world.client.loras.cancelDownload({ repo: HELD_REPO, path: HELD_PATH });
  },
};

/** `diffusion/release-held`: forget the hold and cancel the model downloads. */
export const RELEASE_HELD_MODELS: Preset = {
  about: 'forget the hold and cancel the downloads',
  run: async (world) => {
    world.switches.heldModels.clear();
    return world.client.models.cancelDownload();
  },
};

/** The GPU the world reports when `?mb=` is absent: a 12 GB card. */
const DEFAULT_GPU_MB = 12_288;

/** An NVIDIA PC of `mb` MiB of video memory. */
const nvidiaOf = (mb: number) => ({
  ...HARDWARE_CLASSES.nvidia24,
  gpus: HARDWARE_CLASSES.nvidia24.gpus.map((gpu) => ({
    ...gpu,
    name: 'NVIDIA World GPU',
    vramMb: mb,
  })),
});

/**
 * `world/gpu`: an NVIDIA PC of the size `?mb=` (none at `?mb=0`: the same PC as `hardware/none`): the hardware the studio
 * reports, and with it nvidia-smi's total and the fit marks of both catalogs.
 */
export const WORLD_GPU: Preset = {
  about:
    'the GPU the world reports, `?mb=` of total memory (default 12288; `?mb=0` none, `?mb=8192` an 8 GB card): the fit marks of both catalogs (diffusion and LLM) follow',
  run: async (world, query) => {
    const mb = Number(query.get('mb') ?? DEFAULT_GPU_MB);
    if (!Number.isInteger(mb) || mb < 0) {
      throw new Error('?mb= must be a whole number of megabytes (0: no GPU)');
    }
    await setHardware(world, mb > 0 ? nvidiaOf(mb) : HARDWARE_CLASSES.none);
    return { gpuTotalMb: world.switches.gpuTotalMb ?? null };
  },
};

/** The slug of the project `projects/lost` makes. */
const LOST_SLUG = 'lost-folder';

/** `projects/lost`: a project with frames whose output folder is gone from the disk. */
const LOST_PROJECT: Preset = {
  about:
    'a project `lost-folder` («Втрачена тека») with 4 frames whose output folder is then removed from the disk: its row in the panel reads folder missing; answers `{ project: { id, name, slug } }`; idempotent',
  run: async (world) => {
    const { client } = world;
    const outputRoot = join(world.dataDir, 'projects', LOST_SLUG);
    const found = (await client.projects.list()).find((one) => one.slug === LOST_SLUG);
    const project =
      found ?? (await client.projects.add({ slug: LOST_SLUG, name: 'Втрачена тека', outputRoot }));
    if (found === undefined) {
      await addFrames(world, project, 'lost', 4);
    }
    rmSync(outputRoot, { recursive: true, force: true });
    // the studio keeps a folder's answer for minutes: the project is asked about afresh, as the window does when it opens one
    await waitFor(
      async () =>
        (await client.projects.list({ recheck: project.id })).find((one) => one.slug === LOST_SLUG)
          ?.folderMissing === true,
      'the project to read folder missing',
    );
    return { project: { id: project.id, name: project.name, slug: project.slug } };
  },
};

/** `gallery/versions`: the newest frame of the studio gets a second version, so its card has a history. */
const CARD_WITH_VERSIONS: Preset = {
  about:
    'the newest frame of the studio (the project the gallery opens on) gets a second version (an edit made as a version): its card holds two, the new one the main, so the viewer shows the history row; answers `{ cardId, versions }`',
  needs: async (world) =>
    (await world.client.frames.list({ limit: 1 })).items.length > 0
      ? undefined
      : 'the studio has no frame to give a version: use a scene with frames (gallery)',
  run: async (world) => {
    const { client } = world;
    const [base] = (await client.frames.list({ limit: 1 })).items;
    if (base === undefined) {
      throw new Error('the studio has no frame');
    }
    const { turnId } = await client.generate.submit({
      projectId: base.projectId,
      threadId: base.threadId,
      model: STUB,
      mode: 'tint',
      prompt: 'a tinted frame',
      profile: 'sketch',
      init: base.id,
      seeds: [77],
      asVersion: true,
    });
    await turnEnded(world, turnId);
    const history = await client.frames.versions({ id: base.id });
    return { cardId: history.cardId, versions: history.items.length };
  },
};

/** The presets of this file (spread into `PRESETS`). */
export const STATE_PRESETS: Readonly<Record<string, Preset>> = {
  ...HUB_DIFFUSION_PRESETS,
  'gallery/versions': CARD_WITH_VERSIONS,
  'world/gpu': WORLD_GPU,
  'projects/lost': LOST_PROJECT,
  'llm/loading': llmServerPreset(
    "the helper is the studio's own and its llama-server is loading and never finishes: `llm.server` reads `starting`, the memory row `loading`; `llm/absent` cancels it (the row's «Скасувати»)",
    'starting',
    async (world) => {
      // the script is for the next start only: bring the helper to `stopped` first, so no start of another preset takes it
      await bringToStopped(world);
      world.llama.scripts.push({ loadingPolls: LOADING_POLLS });
      // the load the user's «Завантажити» makes: its row can be cancelled (so is a `llm.restart` start)
      await webClient(world).memory.load({ targets: [{ llm: true }], to: 'auto' });
    },
  ),
  'llm/absent': llmServerPreset(
    "the helper is the studio's own and out of memory (the SPA's «Вивантажити» on its row): `llm.server` reads `stopped`, its memory row `absent`; the next call or `llm/ready` starts it (a failed start stays failed until `llm/ready`, as for the user)",
    'stopped',
    bringToStopped,
  ),
  'downloads/running-queued': {
    about:
      'the top bar’s «Завантаження»: the big LoRA is held at about 40 % (running) and the made-up model Dusk Giant waits behind it (three files queued); answers `models.downloads`',
    run: async (world) => {
      if (!(await heldRuns(world))) {
        await holdAndDownload(world, QWEN, HELD_REPO, HELD_PATH);
        await waitFor(() => heldRuns(world), 'the held LoRA to run');
      }
      await world.client.models.download({ targets: [DUSK_MODEL] });
      await waitFor(
        async () =>
          (await downloadsOf(world)).downloads.some(
            (one) => one.catalog === 'models' && one.target === DUSK_MODEL,
          ),
        'the model to be queued',
      );
      return downloadsOf(world);
    },
  },
  'downloads/helpers': {
    about:
      'the top bar’s «Завантаження» with helper models: the preview decoder is held at about 40 % (running) and the cut-out checkpoint `ckpt_fast.pth` (the model host has no such file) is a kept failure; answers `models.downloads`',
    run: async (world) => {
      const { client, switches } = world;
      await client.helpers.download({ id: HELPER_FAILING });
      await waitFor(
        async () =>
          (await client.models.endedDownloads()).failed.some(
            (one) => one.catalog === 'helpers' && one.id === HELPER_FAILING,
          ),
        'the cut-out checkpoint download to fail',
      );
      switches.heldModels.add(HELPER_HELD_FILE);
      await client.helpers.download({ id: HELPER_HELD });
      await waitFor(
        async () =>
          (await downloadsOf(world)).downloads.some(
            (one) => one.catalog === 'helpers' && one.id === HELPER_HELD,
          ),
        'the preview decoder to join the chain',
      );
      return downloadsOf(world);
    },
  },
  'downloads/ended': {
    about:
      'the top bar’s «Завантаження» after downloads that ended without their file: the cancelled Dusk Giant keeps its `.part` (a line under «Не завершено» with the model’s name, its size, «Продовжити» and a delete) and the failed Ember Pro (the model host answered 503) is a kept failure; answers `models.endedDownloads`',
    run: async (world) => {
      const { client, switches } = world;
      const held = diffusionFileName(DUSK_MODEL);
      switches.heldModels.add(held);
      await client.models.download({ targets: [DUSK_MODEL] });
      await waitFor(async () => {
        const [dusk] = await client.models.files({ models: [DUSK_MODEL] });
        const percent = dusk?.files.find((file) => file.role === 'diffusion')?.download?.percent;
        return percent !== undefined && percent >= 30;
      }, 'the Dusk Giant download to reach 30 %');
      await client.models.cancelDownload();
      switches.heldModels.delete(held); // a resume now runs through
      switches.modelStatus = 503;
      await client.models.download({ targets: [FAILING_MODEL] });
      await waitFor(
        async () =>
          (await client.models.endedDownloads()).failed.some(
            (one) => one.catalog === 'models' && one.target === FAILING_MODEL,
          ),
        'the Ember Pro download to fail',
      );
      await waitFor(
        async () => (await downloadsOf(world)).downloads.length === 0,
        'the failed downloads to leave the chain',
      );
      switches.modelStatus = undefined;
      const ended = await client.models.endedDownloads();
      if (!ended.leftovers.some((one) => one.catalog === 'models' && one.target === DUSK_MODEL)) {
        throw new Error('the cancelled Dusk Giant left no .part');
      }
      return ended;
    },
  },
  'downloads/clear': {
    about:
      'forget the holds and stop the held LoRA, the queued models and the helper models; answers `models.downloads`',
    run: async (world) => {
      const query = new URLSearchParams();
      await RELEASE_HELD_LORA.run(world, query);
      await RELEASE_HELD_MODELS.run(world, query);
      await world.client.helpers.cancel({});
      await waitFor(
        async () => (await downloadsOf(world)).downloads.length === 0,
        'the download chain to empty',
      );
      return downloadsOf(world);
    },
  },
};
