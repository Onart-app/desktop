import { describe, expect, it } from 'vitest';

import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { ManifestSchema } from './manifest.ts';
import {
  ModelRoleSourcesSchema,
  ModelSourceSchema,
  ModelVariantSchema,
  UrlVariantSchema,
  sourceFileName,
  variantFileName,
  variantSource,
} from './manifest-sources.ts';

const COMMIT = 'a8342359c61979b06a8dafb1a47991fe1f30e994';
const SHA = 'cb74113cb03faecd79611b01fd7fd642f0aa60d6f0b95086abee214d75eaa57d';
const NAME = 'qwen_image_2.1_int8_convrot.safetensors';

const source = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  url: `https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/${COMMIT}/diffusion_models/${NAME}`,
  bytes: 7256783064,
  sha256: SHA,
  folder: 'diffusion_models',
  ...change,
});

describe('ModelSourceSchema', () => {
  it.each([
    ['a branch instead of a commit', { url: 'https://huggingface.co/a/b/resolve/main/x.pth' }],
    ['a GitHub branch', { url: 'https://github.com/a/b/raw/main/x.pth' }],
    [
      'a GitHub path that climbs out of the commit',
      { url: `https://github.com/a/b/raw/${COMMIT}/../main/x.pth` },
    ],
    ['a query string', { url: `https://huggingface.co/a/b/resolve/${COMMIT}/x.pth?download=true` }],
    ['a short sha256', { sha256: SHA.slice(1) }],
    ['a folder that climbs', { folder: '../models' }],
    ['an absolute folder', { folder: 'C:/models' }],
    ['a stray key', { mirror: 'x' }],
  ])('refuses %s', (_name, change) => {
    expect(ModelSourceSchema.safeParse(source(change)).success).toBe(false);
  });

  it('reads the file name a URL ends in, or the source’s own file name when it gives one', () => {
    expect(sourceFileName(source() as { url: string })).toBe(NAME);
    expect(
      sourceFileName({
        url: 'https://civitai.com/api/download/models/1010',
        file: 'ink.safetensors',
      }),
    ).toBe('ink.safetensors');
    expect(sourceFileName({ url: 'https://civitai.com/api/download/models/1010' })).toBe('1010');
  });
});

const variant = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'int8_convrot',
  label: 'INT8',
  url: source().url,
  bytes: 7256783064,
  sha256: SHA,
  origin: 'official',
  ...change,
});

describe('ModelVariantSchema', () => {
  it.each([
    ['an upper-case id', { id: 'INT8' }],
    ['an id of 33 characters', { id: 'a'.repeat(33) }],
    ['an empty label', { label: '' }],
    ['a label of 13 characters', { label: 'x'.repeat(13) }],
    ['another origin', { origin: 'vendor' }],
    ['an experimental flag (no file is marked unverified)', { experimental: true }],
    ['cpu: false', { cpu: false }],
  ])('refuses %s', (_name, change) => {
    expect(ModelVariantSchema.safeParse(variant(change)).success).toBe(false);
  });

  it('names its file by the URL and hands the downloader a source with the role folder', () => {
    const parsed = UrlVariantSchema.parse(variant());
    expect(variantFileName(parsed)).toBe(NAME);
    expect(variantSource({ folder: 'diffusion_models' }, parsed)).toEqual(source());
  });
});

describe('ModelRoleSourcesSchema', () => {
  it('needs at least one variant, a default and a folder', () => {
    const role = { folder: 'diffusion_models', default: 'int8_convrot', variants: [variant()] };
    expect(ModelRoleSourcesSchema.safeParse(role).success).toBe(true);
    expect(ModelRoleSourcesSchema.safeParse({ ...role, variants: [] }).success).toBe(false);
    expect(ModelRoleSourcesSchema.safeParse({ ...role, default: undefined }).success).toBe(false);
    expect(ModelRoleSourcesSchema.safeParse({ ...role, folder: '../x' }).success).toBe(false);
    expect(ModelRoleSourcesSchema.safeParse({ ...role, files: {} }).success).toBe(false);
  });
});

/** The fixture with its `sources.diffusion` replaced (and every other role kept). */
function manifestWith(diffusion: unknown): Record<string, unknown> {
  const base = structuredClone(qwenImage21Manifest) as { sources: Record<string, unknown> };
  return { ...base, sources: { ...base.sources, diffusion } };
}

/** The fixture with its `sources` typed for a test to change. */
interface Role {
  folder: string;
  variants: Record<string, unknown>[];
}
const fixtureSources = (): { sources: Record<'textEncoder' | 'vae', Role> } =>
  structuredClone(qwenImage21Manifest) as { sources: Record<'textEncoder' | 'vae', Role> };
const textEncoderUrl = (): unknown => fixtureSources().sources.textEncoder.variants[0]?.url;

/** The fixture's diffusion role, changed by `change`. */
function diffusionWith(
  change: (role: { default: string; variants: Record<string, unknown>[] }) => void,
) {
  const base = structuredClone(qwenImage21Manifest) as {
    sources: { diffusion: { default: string; variants: Record<string, unknown>[] } };
  };
  change(base.sources.diffusion);
  return manifestWith(base.sources.diffusion);
}

function issuePaths(input: unknown): string[] {
  const result = ManifestSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join('.'));
}

describe('Manifest sources', () => {
  it('refuses the old single-source shape and the old files map, naming the variants', () => {
    expect(issuePaths(manifestWith(source()))).toEqual(
      expect.arrayContaining(['sources.diffusion.default', 'sources.diffusion.variants']),
    );
    const withFiles = { ...(qwenImage21Manifest as object), files: { diffusion: NAME } };
    expect(ManifestSchema.safeParse(withFiles).success).toBe(false);
  });

  it('refuses a default that is not a variant of its role', () => {
    expect(
      issuePaths(
        diffusionWith((role) => {
          role.default = 'nope';
        }),
      ),
    ).toEqual(['sources.diffusion.default']);
  });

  it('refuses a community variant as the default of its role', () => {
    expect(
      issuePaths(
        diffusionWith((role) => {
          role.default = 'int4_convrot';
        }),
      ),
    ).toEqual(['sources.diffusion.default']);
  });

  it('refuses two variants with one id', () => {
    expect(
      issuePaths(
        diffusionWith((role) => {
          role.variants[2] = { ...role.variants[2], id: 'bf16' };
        }),
      ),
    ).toEqual(['sources.diffusion.variants.2.id']);
  });

  it('refuses two variants that save to one file in one folder, also when only the case differs', () => {
    const second = (url: unknown) =>
      issuePaths(
        diffusionWith((role) => {
          role.variants[2] = { ...role.variants[2], url };
        }),
      );
    const taken = String(
      (qwenImage21Manifest as { sources: { diffusion: { variants: { url: string }[] } } }).sources
        .diffusion.variants[1]?.url,
    );
    expect(second(taken)).toEqual(['sources.diffusion.variants.2.url']);
    expect(second(taken.replace('int8_convrot', 'INT8_convrot'))).toEqual([
      'sources.diffusion.variants.2.url',
    ]);
  });

  it('refuses one file name in one folder across two roles', () => {
    const base = fixtureSources();
    base.sources.vae.folder = base.sources.textEncoder.folder;
    base.sources.vae.variants[0] = { ...base.sources.vae.variants[0], url: textEncoderUrl() };
    expect(issuePaths(base)).toEqual(['sources.vae.variants.0.url']);
  });

  it('refuses cpu on a role other than the text encoder, and takes it on the encoder', () => {
    expect(
      issuePaths(
        diffusionWith((role) => {
          role.variants[0] = { ...role.variants[0], cpu: true };
        }),
      ),
    ).toEqual(['sources.diffusion.variants.0.cpu']);
    const base = structuredClone(qwenImage21Manifest) as {
      sources: { textEncoder: { variants: Record<string, unknown>[] } };
    };
    base.sources.textEncoder.variants[0] = { ...base.sources.textEncoder.variants[0], cpu: true };
    expect(ManifestSchema.safeParse(base).success).toBe(true);
  });

  it('refuses a non-URL without throwing, and keeps a bad percent-encoding raw as the file name', () => {
    const withUrl = (url: string) =>
      diffusionWith((role) => {
        role.variants[0] = { ...role.variants[0], url };
      });
    expect(ManifestSchema.safeParse(withUrl('not a url')).success).toBe(false);
    const raw = `https://huggingface.co/a/b/resolve/${'a'.repeat(40)}/x%E0%A4%A`;
    const parsed = ManifestSchema.parse(withUrl(raw));
    expect(variantFileName(parsed.sources?.diffusion?.variants[0] ?? { url: '' })).toBe(
      'x%E0%A4%A',
    );
  });
});
