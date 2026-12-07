import { ModelInfoSchema } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

import type { LoraRecommendation } from '@onart/contracts';

afterEach(stopFakeStudio);

const MODEL = ModelInfoSchema.parse({
  id: 'qwen-image-2.1',
  name: 'Qwen',
  engine: 'comfy',
  default: true,
  modes: [{ name: 't2i', label: 'T2I', inputs: { refs: null, init: false, mask: false } }],
  profiles: [
    { name: 'sketch', label: 'S', longSide: 768, steps: 15, cfg: 1, cfgWithNegative: 3 },
    {
      name: 'standard',
      label: 'M',
      longSide: 1024,
      steps: 25,
      cfg: 1,
      cfgWithNegative: 3,
      default: true,
    },
    { name: 'detail', label: 'L', longSide: 2048, steps: 40, cfg: 1, cfgWithNegative: 3 },
  ],
  aspects: ['1:1'],
  steps: { min: 1, max: 60 },
  cfg: { min: 1, max: 8, step: 0.5 },
  samplers: ['euler', 'dpmpp_2m'],
  schedulers: ['simple'],
  limits: { minSide: 256, maxSide: 2048 },
  supports: { loras: true, negative: true, transparent: false },
});

const stated = <T>(value: T) => ({ value, source: 'readme' as const, line: 'a line' });

const INK: LoraRecommendation = {
  name: 'ink.safetensors',
  strength: stated(0.8),
  steps: stated(8),
  cfg: stated(1),
  sampler: stated('euler'),
  longSide: stated(1536),
  triggerWords: ['inkwash'],
  triggerSource: 'card',
};

const BARE: LoraRecommendation = {
  name: 'bare.safetensors',
  triggerWords: [],
  triggerSource: null,
};

const studio = (recommended: Record<string, LoraRecommendation>) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/models/list': () => [MODEL],
      '/rpc/loras/recommended': (input) =>
        recommended[(input as { name: string }).name] ?? { error: 'NOT_FOUND' },
    }),
  );

const RUN = ['run', '--project', 'demo', '--prompt', 'a fox', '--lora', 'ink.safetensors'];

const sent = (): Record<string, unknown> =>
  (inputsOf('/rpc/generate/submit') as Record<string, unknown>[]).at(-1) ?? {};

describe('onart loras recommended', () => {
  it('asks the studio for the LoRA on the model and prints what it recommends', async () => {
    const url = await studio({ 'ink.safetensors': INK });

    const { exitCode, json } = await gen(['loras', 'recommended', 'ink.safetensors'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/loras/recommended')).toEqual([
      { model: 'qwen-image-2.1', name: 'ink.safetensors' },
    ]);
    expect(json).toMatchObject({ recommended: { strength: { value: 0.8 } } });
  });
});

describe('onart run --lora-recommended', () => {
  it('sets the strength, the settings through the profile’s path and the trigger words, and says so', async () => {
    const url = await studio({ 'ink.safetensors': INK });

    const { json } = await gen([...RUN, '--lora-recommended'], { ONART_URL: url });

    expect(sent()).toMatchObject({
      prompt: 'a fox, inkwash',
      loras: [{ name: 'ink.safetensors', strength: 0.8 }],
      advanced: { steps: 8 },
      size: 1536,
    });
    expect(sent().advanced).not.toHaveProperty('cfg');
    expect(json.warnings).toContain(
      '--lora-recommended: applied ink.safetensors strength 0.8, steps 8, cfg 1, sampler euler, longSide 1536, prompt words inkwash',
    );
  });

  it('lets an option given by hand win, and adds no word the prompt already holds', async () => {
    const url = await studio({ 'ink.safetensors': INK });
    const hand = ['--prompt', 'a fox in Inkwash style', '--lora', 'ink.safetensors:0.5'];

    await gen(['run', '--project', 'demo', ...hand, '--steps', '20', '--lora-recommended'], {
      ONART_URL: url,
    });

    expect(sent()).toMatchObject({
      prompt: 'a fox in Inkwash style',
      loras: [{ name: 'ink.safetensors', strength: 0.5 }],
      advanced: { steps: 20 },
    });
  });

  it('changes nothing it is not told, and says so: a LoRA that states nothing, two that disagree', async () => {
    const other = { ...INK, name: 'wash.safetensors', steps: stated(12), triggerWords: [] };
    const url = await studio({
      'bare.safetensors': BARE,
      'ink.safetensors': INK,
      'wash.safetensors': other,
    });
    const bare = ['run', '--project', 'demo', '--prompt', 'a fox', '--lora', 'bare.safetensors'];

    const silent = await gen([...bare, '--lora-recommended'], { ONART_URL: url });
    expect(sent()).not.toHaveProperty('advanced');
    expect(silent.json.warnings).toContain(
      '--lora-recommended: the LoRAs state no recommended settings, nothing changed',
    );

    const split = await gen([...RUN, '--lora', 'wash.safetensors', '--lora-recommended'], {
      ONART_URL: url,
    });
    expect(sent().advanced ?? {}).not.toHaveProperty('steps');
    expect((split.json.warnings as string[]).join(' ')).toContain('left alone: steps');
  });
});
