import { describe, expect, it } from 'vitest';

import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { ManifestSchema } from './manifest.ts';
import {
  COMFY_TEMPLATES_VERSION,
  ManifestCatalogSchema,
  holdsOwnWeights,
} from './manifest-catalog.ts';

const SHA = 'a'.repeat(64);

const TEMPLATE = {
  package: 'comfyui-workflow-templates',
  version: COMFY_TEMPLATES_VERSION,
  name: 'image_flux_krea_dev',
  sha256: SHA,
};

const CATALOG = {
  source: 'template',
  template: TEMPLATE,
  card: 'black-forest-labs/FLUX.1-Krea-dev',
  maker: 'Black Forest Labs',
  params: '12B',
  description: 'FLUX.1 Krea dev text to image.',
  rank: 3,
  date: '2026-07-31',
  roles: { clip_l: 'encoder' },
  memory: { activationMb: 2048 },
  defaultsSource: 'template',
};

/** The Qwen manifest with a `catalog` block (and one more role when asked) for the cross-field cases. */
const withCatalog = (catalog: unknown, extra?: (m: Record<string, unknown>) => void): unknown => {
  const copy = structuredClone(qwenImage21Manifest) as Record<string, unknown>;
  copy.catalog = catalog;
  extra?.(copy);
  return copy;
};

const issueAt = (input: unknown): string[] => {
  const result = ManifestSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join('.'));
};

describe('ManifestCatalogSchema', () => {
  it('requires a template for source "template" and refuses one for "adapter"', () => {
    expect(ManifestCatalogSchema.safeParse({ ...CATALOG, template: undefined }).success).toBe(
      false,
    );
    expect(ManifestCatalogSchema.safeParse({ ...CATALOG, source: 'adapter' }).success).toBe(false);
  });

  it('pins the template to a sha256', () => {
    expect(
      ManifestCatalogSchema.safeParse({ ...CATALOG, template: { ...TEMPLATE, sha256: 'x' } })
        .success,
    ).toBe(false);
  });
});

describe('holdsOwnWeights', () => {
  it('is true for the weights and for a role of no known kind, false for an encoder or a VAE', () => {
    expect(holdsOwnWeights(undefined, 'diffusion')).toBe(true);
    expect(holdsOwnWeights({ main: 'checkpoint' }, 'main')).toBe(true);
    expect(holdsOwnWeights(undefined, 'clip_l')).toBe(true);
    expect(holdsOwnWeights({ clip_l: 'encoder' }, 'clip_l')).toBe(false);
    expect(holdsOwnWeights(undefined, 'vae')).toBe(false);
  });
});

describe('a manifest with a catalog block', () => {
  const adapterBlock = {
    source: 'adapter',
    maker: 'Alibaba',
    description: 'Qwen-Image 2.1.',
    rank: 0,
    defaultsSource: 'card',
  };

  it('needs sources: a model with no files has nothing to weigh', () => {
    const noSources = withCatalog(adapterBlock, (m) => {
      delete m.sources;
    });
    expect(issueAt(noSources)).toEqual(['catalog']);
  });

  /** Adds a `clip_l` source role (a copy of the VAE's, moved to its own folder and file) to the manifest. */
  const addClipRole = (m: Record<string, unknown>): void => {
    const sources = m.sources as Record<string, { folder: string; variants: { url: string }[] }>;
    const clip = structuredClone(sources.vae);
    if (clip === undefined) {
      throw new Error('the fixture has a vae');
    }
    clip.folder = 'clip';
    clip.variants = clip.variants.map((variant) => ({
      ...variant,
      url: 'https://huggingface.co/x/y/resolve/a8342359c61979b06a8dafb1a47991fe1f30e994/clip/clip_l.safetensors',
    }));
    sources.clip_l = clip;
  };

  it('refuses a source role with no kind, and a kind for a role the manifest lacks', () => {
    expect(issueAt(withCatalog(adapterBlock, addClipRole))).toEqual(['catalog.roles.clip_l']);
    const named = withCatalog({ ...adapterBlock, roles: { clip_l: 'encoder' } }, addClipRole);
    expect(ManifestSchema.safeParse(named).success).toBe(true);
    expect(issueAt(withCatalog({ ...adapterBlock, roles: { ghost: 'vae' } }))).toEqual([
      'catalog.roles.ghost',
    ]);
  });
});
