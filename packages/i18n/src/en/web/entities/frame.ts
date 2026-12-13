import type { frame as ukSibling } from '../../../uk/web/entities/frame.ts';
import type { Words } from '../../../words.ts';

const upscale = 'Upscale';
const modelNotInMemory = 'model not in memory';

/** The words of `web/entities/frame`, in English. */
export const frame = {
  params: {
    size: 'Size',
    steps: 'Steps',
    cfg: 'Prompt strength',
    seed: 'Seed',
    stepsDone: (done: number, total: number): string => `${String(done)} of ${String(total)}`,
  },
  fromDeletedCollection: (name: string | undefined): string =>
    `from a deleted collection${name === undefined ? '' : ` ${name}`}`,
  agent: 'Agent',
  upTo: (side: number): string => `up to ${String(side)}`,
  job: {
    cancel: 'Remove frame',
    skip: 'Skip the remaining steps',
    failed: 'Could not finish',
    helperPaused: 'waiting: paused',
    procedure: {
      upscale2048: 'Upscale to 2048',
      upscale,
      cutout: 'Cut out background',
      restore: 'Clean up frame',
      whiten: 'Whiten background',
    },
    state: {
      modelLoading: 'model loading',
      modelNotInMemory,
      paused: 'paused',
      waitingGpu: 'waiting for GPU',
      noFit: 'does not fit in VRAM',
      queued: 'queued',
      waitingEngine: 'waiting for engine',
      starting: 'starting',
      generating: 'generating',
      waitingModel: 'waiting for model',
    },
    acting: {
      upscale: 'upscaling',
      cutout: 'cutting out the background',
      restore: 'cleaning up the frame',
      whiten: 'whitening the background',
    },
    failure: {
      engineUnavailable: 'engine unavailable',
      gpuBusy: 'GPU busy',
      modelNotLoaded: modelNotInMemory,
      unsupportedByModel: 'model cannot do this',
      cancelled: 'removed',
      outOfMemory: 'out of memory',
      cuda: 'CUDA error',
      stalled: (took: string): string =>
        `one step ran for ${took} with no word from the engine: the frame may be too large for the video card's memory`,
      failed: 'failed',
      engineFailed: 'engine failed',
    },
  },
  submit: {
    rerun: 'Regeneration',
    upscale2048: 'Upscale to 2048',
    whiten: 'Background whitening',
    bent: 'Settings adjusted to the model',
    ownReads: (files: readonly string[]): string =>
      files.length === 1
        ? `The engine reads file ${files[0] ?? ''} itself while the job runs: it is not visible in memory`
        : `The engine reads files ${files.join(', ')} itself while the job runs: they are not visible in memory`,
  },
  version: {
    whiteBackground: 'White background',
    main: 'Main',
    makeMain: 'Make main',
    trashed: 'In the trash',
    purged: 'Deleted',
    working: 'Being created',
    queued: 'Queued',
    compare: 'Compare with the open one',
    compareWorking: 'Can be compared when the version is ready',
    remove: 'Delete version',
    removed: 'Version in the trash',
    discarded: 'Version deleted',
    madeMain: 'Version made main',
    makeFailed: 'Could not make it main',
    detach: 'Detach',
    detachHint: 'Make it a separate image',
    detached: 'Version detached',
    detachFailed: 'Could not detach',
    history: 'History',
  },
} satisfies Words<typeof ukSibling>;
