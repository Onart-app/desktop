import { describe, expect, it } from 'vitest';

import {
  buildEntry,
  nextVersion,
  rolesTable,
} from '../../packages/core/src/template-catalog/index.ts';
import { bindGraph, convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import { loadFixture, simpleT2i } from './testing.ts';

import type { Bound, PlannedRole } from '../../packages/core/src/template-catalog/index.ts';
import type { Review } from '../../packages/core/src/template-catalog/index.ts';

function boundSimple(options: Parameters<typeof simpleT2i>[0] = {}): Bound {
  const converted = convertWorkflow(simpleT2i(options), loadFixture());
  if (!converted.ok) {
    throw new Error('converter refused');
  }
  const bound = bindGraph(converted.value);
  if (!bound.ok) {
    throw new Error('binder refused');
  }
  return bound.value;
}

const variant = {
  id: 'fp16',
  label: 'FP16',
  url: `https://huggingface.co/o/r/resolve/${'a'.repeat(40)}/base.safetensors`,
  bytes: 1000,
  sha256: 'b'.repeat(64),
  origin: 'official' as const,
};
const roles: PlannedRole[] = [
  { role: 'checkpoint', folder: 'checkpoints', default: 'fp16', variants: [variant] },
];

const review: Review = {
  id: 'toy',
  label: 'Toy',
  short: 'toy',
  template: 'toy_template',
  maker: 'Maker',
  card: 'o/r',
  rank: 7,
  license: { name: 'MIT', commercial: 'yes' },
  defaultsSource: 'template',
  limits: { minSide: 256, maxSide: 2048, multipleOf: 16 },
  advanced: { steps: [1, 50], cfg: [1, 10, 0.5] },
};

const input = (over: Partial<Parameters<typeof buildEntry>[0]> = {}) => ({
  engine: 'comfy',
  review,
  templatesVersion: '0.11.82',
  index: { name: 'toy_template', description: 'The template text.', date: '2025-01-02' },
  template: { name: 'toy_template', sha256: 'c'.repeat(64) },
  bound: boundSimple(),
  roles,
  ...over,
});

describe('buildEntry', () => {
  it('builds a valid entry from the template, the files and the review', () => {
    const { manifest, bindings, graphSha256 } = buildEntry(input());
    expect(manifest).toMatchObject({
      id: 'toy',
      version: '1.0.0',
      engine: 'comfy',
      modes: { t2i: { label: 'Text to image' } },
      features: { negative: true, transparent: false, seed: true },
      defaults: { steps: 25, cfg: 7, sampler: 'dpmpp_2m', scheduler: 'karras' },
      catalog: {
        source: 'template',
        template: {
          package: 'comfyui-workflow-templates',
          version: '0.11.82',
          name: 'toy_template',
          sha256: 'c'.repeat(64),
        },
        description: 'The template text.',
        date: '2025-01-02',
        rank: 7,
        defaultsSource: 'template',
      },
    });
    expect(bindings.files.checkpoint).toEqual({ node: '1', input: 'ckpt_name' });
    expect(graphSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('lists the default sampler and scheduler first when the review gives none', () => {
    const { advanced } = buildEntry(input()).manifest;
    expect(advanced?.sampler).toContain('dpmpp_2m');
    expect(advanced?.scheduler).toContain('karras');
    const own = buildEntry(
      input({ review: { ...review, advanced: { ...review.advanced, sampler: ['euler'] } } }),
    ).manifest;
    expect(own.advanced?.sampler).toEqual(['dpmpp_2m', 'euler']);
  });

  it('derives the profiles from the native size: sketch ¾, standard native, detail the largest area side the limits allow, on the grid', () => {
    const profiles = (limits: Review['limits'], latent: number[]) =>
      buildEntry(input({ review: { ...review, limits }, bound: boundSimple({ latent }) })).manifest
        .profiles;
    expect(
      profiles({ minSide: 256, maxSide: 2048, multipleOf: 16 }, [1024, 1024, 1]),
    ).toMatchObject({
      sketch: { longSide: 768 },
      standard: { longSide: 1024 },
      detail: { longSide: 2048 },
    });
    // the longest side 2752 is no area side: the square of 4 300 800 px has the side 2073, on the grid 2064
    expect(
      profiles(
        { minSide: 256, maxSide: 2752, multipleOf: 16, maxPixels: 4_300_800 },
        [1024, 1024, 1],
      ),
    ).toMatchObject({ detail: { longSide: 2064 } });
    expect(profiles({ minSide: 512, maxSide: 1536, multipleOf: 64 }, [1024, 768, 1])).toMatchObject(
      {
        sketch: { longSide: 768 },
        standard: { longSide: 1024 },
        detail: { longSide: 1536 },
      },
    );
    expect(profiles({ minSide: 256, maxSide: 1024, multipleOf: 8 }, [512, 512, 1])).toMatchObject({
      sketch: { longSide: 384 },
      detail: { longSide: 1024 },
    });
  });

  it('gives the profiles their steps by the rule, and a distilled model its makers’ count alone', () => {
    const steps = (over: Partial<Review>) => {
      const { manifest } = buildEntry(input({ review: { ...review, ...over } }));
      return {
        profiles: Object.values(manifest.profiles).map((profile) => profile.steps),
        range: manifest.advanced?.steps,
        standard: manifest.defaults.steps,
      };
    };
    expect(steps({})).toEqual({ profiles: [12, 25, 38], range: [1, 50], standard: 25 });
    expect(steps({ distilled: { steps: 4, source: 'https://example.com/card' } })).toEqual({
      profiles: [4, 4, 4],
      range: [4, 4],
      standard: 4,
    });
  });

  it('offers the negative only when the template binds one and runs above cfg 1', () => {
    const cfgOne = buildEntry(
      input({ bound: boundSimple({ sampler: [1, 'fixed', 4, 1, 'euler', 'simple', 1] }) }),
    );
    expect(cfgOne.bindings.negative).toBeDefined();
    expect(cfgOne.manifest.features.negative).toBe(false);
  });

  it('builds an entry for a template with no cfg to propose: cfg 1, no cfg range, no negative', () => {
    const base = boundSimple();
    const bindings = Object.fromEntries(
      Object.entries(base.bindings).filter(([name]) => name !== 'cfg'),
    ) as Bound['bindings'];
    const entry = buildEntry(
      input({
        bound: { ...base, bindings, proposal: { ...base.proposal, cfg: undefined } },
      }),
    );
    expect(entry.manifest.defaults.cfg).toBe(1);
    expect(entry.manifest.advanced?.cfg).toBeUndefined();
    expect(entry.manifest.features.negative).toBe(false);
  });

  it('carries the review negative as the default and no other', () => {
    expect(buildEntry(input()).manifest.defaults.negative).toBeUndefined();
    expect(
      buildEntry(input({ review: { ...review, negative: 'blurry' } })).manifest.defaults.negative,
    ).toBe('blurry');
  });

  it('names the kind of the checkpoint role in catalog.roles', () => {
    expect(buildEntry(input()).manifest.catalog?.roles).toEqual({ checkpoint: 'checkpoint' });
  });

  it('refuses an entry whose files do not match the bindings', () => {
    expect(() => buildEntry(input({ roles: [] }))).toThrow();
  });
});

describe('nextVersion', () => {
  it.each([
    [undefined, 'a', '1.0.0'],
    [{ version: '1.0.0', graphSha256: 'a' }, 'a', '1.0.0'],
    [{ version: '1.0.0', graphSha256: 'a' }, 'b', '1.0.1'],
    [{ version: '2.3.9', graphSha256: 'a' }, 'b', '2.3.10'],
  ])('%j with graph %s → %s', (previous, hash, expected) => {
    expect(nextVersion(previous, hash)).toBe(expected);
  });
});

describe('rolesTable', () => {
  it('names the kind of a numbered role by its name less the number, and a file the template adds as an add-on', () => {
    const role = (name: string): PlannedRole => ({
      role: name,
      folder: 'x',
      default: 'a',
      variants: [],
    });
    expect(rolesTable(['diffusion2', 'vae2', 'checkpoint2', 'lora', 'lora2'].map(role))).toEqual({
      diffusion2: 'diffusion',
      vae2: 'vae',
      checkpoint2: 'checkpoint',
      lora: 'addon',
      lora2: 'addon',
    });
  });

  it('leaves the common roles to their names and names the extra encoder slots and the checkpoint', () => {
    const role = (name: string): PlannedRole => ({
      role: name,
      folder: 'x',
      default: 'a',
      variants: [],
    });
    expect(
      rolesTable(
        ['diffusion', 'textEncoder', 'textEncoder2', 'textEncoder4', 'vae', 'checkpoint'].map(role),
      ),
    ).toEqual({ textEncoder2: 'encoder', textEncoder4: 'encoder', checkpoint: 'checkpoint' });
  });
});
