import { beforeEach, describe, expect, it } from 'vitest';

import { ModelInfoSchema } from '@onart/contracts';

import { frameFixture } from '../../testing/fixtures.ts';
import { qwenInfo } from '../../testing/fake-models.ts';
import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { detailOnlyRequest } from './detail-act.ts';

import type { FrameId, ModelInfo } from '@onart/contracts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { DetailOnly } from './detail-act.ts';

const FRAME = 'frm_000000000a' as FrameId;
const PASS: DetailOnly = {
  frame: FRAME,
  mask: { id: 'ast_000000000d', width: 1024, height: 1536, detail: { areas: 1, strength: 0.4 } },
};

/** Plain Qwen-Image 2.1 (what the frame was made by) and a Turbo model beside it. */
const plain = (): ModelInfo => qwenInfo();
const turbo = (over: Partial<ModelInfo> = {}): ModelInfo =>
  ModelInfoSchema.parse({
    ...qwenInfo(),
    id: 'qwen-image-2.1-turbo',
    name: 'Qwen-Image 2.1 Turbo',
    default: undefined,
    ...over,
  });

/** A studio that holds the frame (made by plain Qwen, with a LoRA and a negative) and the given models. */
function studio(models: ModelInfo[]): StudioClient {
  const frame = frameFixture(FRAME, {
    model: 'qwen-image-2.1',
    negative: 'blurry',
    loras: [{ name: 'ink', strength: 0.6, sha256: 'c'.repeat(64) }],
  });
  return {
    frames: { get: () => Promise.resolve(frame) },
    models: { list: () => Promise.resolve(models) },
  } as unknown as StudioClient;
}

const PANEL_LORAS = [{ name: 'glow', strength: 0.8 }];

beforeEach(() => {
  clearToasts();
});

describe('detailOnlyRequest', () => {
  it('draws on the model the panel shows, in its start-image mode, with the panel’s LoRAs', async () => {
    const request = await detailOnlyRequest(studio([plain(), turbo()]), PASS, {
      id: 'qwen-image-2.1-turbo',
      loras: PANEL_LORAS,
    });
    expect(request).toMatchObject({
      model: 'qwen-image-2.1-turbo',
      mode: 'img2img',
      init: FRAME,
      prompt: 'a fox in snow',
      seeds: [4242],
      negative: 'blurry',
      loras: PANEL_LORAS,
    });
  });

  it('is the frame’s own request, its LoRAs and negative, when the panel shows the frame’s model', async () => {
    const request = await detailOnlyRequest(studio([plain(), turbo()]), PASS, {
      id: 'qwen-image-2.1',
      loras: PANEL_LORAS,
    });
    expect(request).toMatchObject({
      model: 'qwen-image-2.1',
      negative: 'blurry',
      loras: [{ name: 'ink', strength: 0.6 }],
    });
  });

  it('carries no negative when the panel’s model takes none', async () => {
    const noNegative = turbo({ supports: { ...turbo().supports, negative: false } });
    const request = await detailOnlyRequest(studio([plain(), noNegative]), PASS, {
      id: noNegative.id,
      loras: [],
    });
    expect(request).not.toBeNull();
    expect(request).not.toHaveProperty('negative');
  });

  describe('a frame made with references', () => {
    const REFS = ['frm_0000000071', 'ast_0000000072'];

    /** A studio whose frame was made with `REFS` (as its turn stored them), alive and well, and the given models. */
    function refsStudio(models: ModelInfo[]): StudioClient {
      const made = frameFixture(FRAME, {
        model: 'qwen-image-2.1',
        refs: REFS.map(() => 'e'.repeat(64)),
      });
      const turns = [{ id: made.turnId, kind: 'generate', request: { ...made, refs: REFS } }];
      return {
        frames: {
          get: ({ id }: { id: FrameId }) =>
            Promise.resolve(id === FRAME ? made : frameFixture(id, { status: 'active' })),
        },
        models: { list: () => Promise.resolve(models) },
        threads: { get: () => Promise.resolve({ thread: { id: made.threadId }, turns }) },
      } as unknown as StudioClient;
    }

    /** The model's start-image mode with room for `max` references (none: it takes none). */
    const takingRefs = (max: number | null): ModelInfo => {
      const info = plain();
      return {
        ...info,
        modes: info.modes.map((mode) =>
          mode.name === 'img2img'
            ? { ...mode, inputs: { ...mode.inputs, refs: max === null ? null : { min: 0, max } } }
            : mode,
        ),
      };
    };

    it('carries them with the painted areas where the mode takes them', async () => {
      const request = await detailOnlyRequest(refsStudio([takingRefs(3)]), PASS);

      expect(request).toMatchObject({ init: FRAME, refs: REFS, mask: PASS.mask.id });
      expect(toasts).toEqual([]);
    });

    it('runs without them on a mode that takes none, and says so once', async () => {
      const request = await detailOnlyRequest(refsStudio([takingRefs(null)]), PASS);

      expect(request).not.toHaveProperty('refs');
      expect(toasts.map((toast) => toast.text)).toEqual([w().common.refsNotTaken]);
    });
  });

  it('sends nothing and says so when the panel’s model takes no start image', async () => {
    const textOnly = turbo({ modes: turbo().modes.filter((mode) => !mode.inputs.init) });
    const request = await detailOnlyRequest(studio([plain(), textOnly]), PASS, {
      id: textOnly.id,
      loras: [],
    });
    expect(request).toBeNull();
    expect(toasts.map((toast) => toast.text)).toEqual([w().common.noDetailMode]);
  });
});
