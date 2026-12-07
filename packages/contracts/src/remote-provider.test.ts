import { describe, expect, it } from 'vitest';

import { ERROR_CODES, ErrorPayloadSchema } from './errors.ts';
import { ManifestSchema } from './manifest.ts';
import { frameEstimate } from './remote-price.ts';
import { CloudFileSchema, REMOTE_SERVICE_IDS } from './remote-provider.ts';

const REMOTE_ROW = {
  id: 'fal-test',
  version: '0.1.0',
  label: 'Test',
  engine: 'fal',
  license: { name: 'Test', commercial: 'unknown' },
  modes: { t2i: {} },
  features: { negative: false, transparent: false, seed: true },
  defaults: { steps: 28, cfg: 3.5 },
  profiles: {
    sketch: { longSide: 768 },
    standard: { longSide: 1024 },
    detail: { longSide: 1536 },
  },
  remote: { provider: 'fal', endpoint: 'fal-ai/flux/dev' },
};

const FILES = {
  folder: 'diffusion_models',
  default: 'int8',
  variants: [
    {
      id: 'int8',
      label: 'INT8',
      url: `https://huggingface.co/test/fake/resolve/${'a'.repeat(40)}/diffusion_models/fake.safetensors`,
      bytes: 200,
      sha256: '8'.repeat(64),
      origin: 'official',
    },
  ],
};

describe('a remote model in the contracts', () => {
  it('has no files: a manifest with a remote block and sources, loras or a catalog row is refused', () => {
    expect(ManifestSchema.safeParse(REMOTE_ROW).success).toBe(true);
    const withFiles = { ...REMOTE_ROW, sources: { diffusion: FILES } };
    const result = ManifestSchema.safeParse(withFiles);
    expect(result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'))).toEqual([
      'sources',
    ]);
  });

  it('keeps the stored key of every service the table names, and nothing it does not: a protocol’s key lives only in its connection', () => {
    const keys = Object.fromEntries(REMOTE_SERVICE_IDS.map((id) => [id, `${id}-key`]));
    const connection = {
      id: 'openai-compatible-1',
      type: 'openai-compatible',
      address: 'https://api.example.test/v1',
      key: 'connection-key',
      models: [],
    };
    const parsed = CloudFileSchema.parse({
      ...keys,
      'openai-compatible': 'loose-key',
      connections: [connection],
      connectionsMade: 1,
      agentsMaySpend: true,
      stray: 'x',
    });
    expect(parsed).toEqual({
      ...keys,
      connections: [connection],
      connectionsMade: 1,
      agentsMaySpend: true,
    });
  });

  it('prices a frame only at a size its table names, while a price with no table holds for every size', () => {
    const quoted = {
      amount: 0.041,
      unit: 'image' as const,
      currency: 'USD' as const,
      sizes: [
        { width: 1024, height: 1024, amount: 0.053 },
        { width: 1024, height: 1536, amount: 0.041 },
      ],
    };
    expect(frameEstimate(quoted, { width: 1024, height: 1024 })).toBe(0.053);
    expect(frameEstimate(quoted, { width: 1024, height: 1000 })).toBeUndefined();
    const flat = { amount: 0.04, unit: 'megapixel' as const, currency: 'USD' as const };
    expect(frameEstimate(flat, { width: 2048, height: 2048 })).toBe(0.16);
  });

  it('says why a provider failed: PROVIDER_FAILED without its provider and reason is no error payload', () => {
    const payload = { code: ERROR_CODES.PROVIDER_FAILED, message: 'No credit left' };
    expect(ErrorPayloadSchema.safeParse(payload).success).toBe(true);
    expect(ErrorPayloadSchema.safeParse({ ...payload, details: { provider: 'fal' } }).success).toBe(
      false,
    );
    expect(
      ErrorPayloadSchema.safeParse({
        ...payload,
        details: { provider: 'fal', reason: 'balance', message: 'No credit left' },
      }).success,
    ).toBe(true);
  });
});
