import { describe, expect, it } from 'vitest';

import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import {
  canRunOnCpu,
  firstRefSize,
  ManifestSchema,
  modeInputs,
  resolveModelFiles,
  roleVariant,
} from './manifest.ts';

/** A deep copy of the fixture with one change applied, for negative cases. */
function variant(change: (m: Record<string, unknown>) => void): unknown {
  const copy = structuredClone(qwenImage21Manifest) as Record<string, unknown>;
  change(copy);
  return copy;
}

function issuePaths(input: unknown): string[] {
  const result = ManifestSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join('.'));
}

const KREA_2_TURBO = {
  id: 'krea-2-turbo',
  version: '0.1.0',
  label: 'Krea 2 Turbo',
  engine: 'comfy',
  license: { name: 'Krea 2 License', commercial: 'restricted', note: 'company revenue under $1M' },
  modes: { t2i: {} },
  features: { negative: false, transparent: false, seed: true },
  defaults: { steps: 8, cfg: 1 },
  profiles: {
    sketch: { longSide: 768 },
    standard: { longSide: 1024 },
    detail: { longSide: 1536 },
  },
};

describe('ManifestSchema', () => {
  it('refuses a maxSide that is not a multiple of the engine grid: a draw box would pass it', () => {
    const withLimits = (limits: Record<string, number>): unknown =>
      variant((m) => {
        m.limits = limits;
      });
    expect(
      ManifestSchema.safeParse(withLimits({ minSide: 256, maxSide: 2048, multipleOf: 16 })).success,
    ).toBe(true);
    expect(
      ManifestSchema.safeParse(withLimits({ minSide: 256, maxSide: 2000, multipleOf: 64 })).success,
    ).toBe(false);
  });

  it('reads an entry stored with the dropped dialect.prompting, without that key', () => {
    const stored = variant((m) => {
      m.dialect = { ...(m.dialect as object), prompting: { writing: 'HOW TO WRITE', floor: 400 } };
    });
    const parsed = ManifestSchema.safeParse(stored);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.dialect).toEqual(ManifestSchema.parse(qwenImage21Manifest).dialect);
  });

  it.each([
    [
      'an unknown key (typo)',
      (m: Record<string, unknown>) => {
        m.featurs = {};
      },
      '',
    ],
    [
      'refs min above max',
      (m: Record<string, unknown>) => {
        (m.modes as Record<string, unknown>).edit = { refs: { min: 3, max: 1 } };
      },
      'modes.edit.refs',
    ],
    [
      'cfg>1 without cfgWithNegative',
      (m: Record<string, unknown>) => {
        delete (m.defaults as Record<string, unknown>).cfgWithNegative;
      },
      'defaults.cfgWithNegative',
    ],
    [
      'prompt transparency without a dialect',
      (m: Record<string, unknown>) => {
        delete m.dialect;
      },
      'dialect.transparent',
    ],
    [
      'refine to an unknown profile',
      (m: Record<string, unknown>) => {
        m.refine = { to: 'ultra', strategy: 'x' };
      },
      'refine.to',
    ],
    [
      'an inDim key that does not compile',
      (m: Record<string, unknown>) => {
        (m.loras as { match: Record<string, unknown> }).match.inDim = { key: '(', dim: 4096 };
      },
      'loras.match.inDim.key',
    ],
    [
      'LoRA default outside its range',
      (m: Record<string, unknown>) => {
        (m.loras as { strength: Record<string, number> }).strength.default = 3;
      },
      'loras.strength',
    ],
    [
      'LoRA key pattern that does not compile',
      (m: Record<string, unknown>) => {
        (m.loras as { match: Record<string, unknown> }).match.keys = ['('];
      },
      'loras.match.keys.0',
    ],
  ])('rejects %s', (_name, change, path) => {
    expect(issuePaths(variant(change))).toContain(path);
  });

  it('rejects a manifest with no modes', () => {
    expect(
      issuePaths(
        variant((m: Record<string, unknown>) => {
          m.modes = {};
        }),
      ),
    ).toContain('modes');
  });
});

describe('ManifestSchema, options for the UI', () => {
  it('requires the default sampler and scheduler to be among the offered ones', () => {
    const offering = (sampler: string[], scheduler: string[]) =>
      variant((m) => {
        m.defaults = {
          steps: 25,
          cfg: 1,
          cfgWithNegative: 2.5,
          sampler: 'euler',
          scheduler: 'simple',
        };
        m.advanced = { steps: [1, 60], cfg: [1, 6, 0.5], sampler, scheduler };
      });

    expect(ManifestSchema.safeParse(offering(['euler', 'heun'], ['simple'])).success).toBe(true);
    expect(issuePaths(offering(['heun'], ['simple']))).toEqual(['advanced.sampler']);
    expect(issuePaths(offering(['euler'], ['karras']))).toEqual(['advanced.scheduler']);
  });
});

describe('modeInputs', () => {
  const manifest = ManifestSchema.parse(qwenImage21Manifest);

  it('spells out a mode with nothing declared', () => {
    expect(modeInputs(manifest.modes.t2i ?? {})).toEqual({
      refs: { min: 0, max: 0 },
      init: false,
      mask: false,
      images: {},
      strength: undefined,
      size: 'aspect',
    });
  });

  it('sizes an edit from its first ref, and anything else from the aspect', () => {
    expect(modeInputs(manifest.modes.edit ?? {}).size).toBe('firstRef');
    expect(modeInputs(manifest.modes.ref ?? {}).size).toBe('aspect');
    expect(modeInputs({ size: 'aspect' }).size).toBe('aspect');
  });

  it('reads strength as taking an init image', () => {
    expect(modeInputs(manifest.modes.img2img ?? {})).toMatchObject({ init: true, strength: 0.65 });
  });

  it('reads a mask as taking an init image too', () => {
    expect(modeInputs({ mask: true })).toMatchObject({ init: true, mask: true });
  });
});

describe('firstRefSize', () => {
  it.each([
    [{ width: 1000, height: 800 }, 1024, { width: 1152, height: 928 }],
    [{ width: 1000, height: 1000 }, 1024, { width: 1024, height: 1024 }],
    [{ width: 1920, height: 1080 }, 1024, { width: 1376, height: 768 }],
    [{ width: 4000, height: 1000 }, 768, { width: 1536, height: 384 }],
  ])('ref %j at long side %i → %j', (ref, longSide, expected) => {
    expect(firstRefSize(ref, longSide)).toEqual(expected);
  });

  it('sends an exact half to the even neighbour, as the Qwen edit node does', () => {
    // 4225 x 4096 at 1024: the width is 1040 px = 32.5 steps, so 32 (even), not 33
    expect(firstRefSize({ width: 4225, height: 4096 }, 1024)).toEqual({
      width: 1024,
      height: 1024,
    });
    expect(firstRefSize({ width: 4096, height: 4225 }, 1024)).toEqual({
      width: 1024,
      height: 1024,
    });
    // 9409 x 4096: 1552 px = 48.5 steps, so 48 (even), not 49; the height is no tie
    expect(firstRefSize({ width: 9409, height: 4096 }, 1024)).toEqual({ width: 1536, height: 672 });
    // an odd floor goes up as before: 1584 px = 49.5 steps -> 50
    expect(firstRefSize({ width: 9801, height: 4096 }, 1024).width).toBe(1600);
    // the neighbours of a tie are no ties
    expect(firstRefSize({ width: 4226, height: 4096 }, 1024).width).toBe(1056);
  });

  it('keeps the profile area and snaps to the 32 grid', () => {
    const { width, height } = firstRefSize({ width: 1234, height: 987 }, 1024);
    expect(width % 32).toBe(0);
    expect(height % 32).toBe(0);
    expect(Math.abs(width * height - 1024 * 1024) / (1024 * 1024)).toBeLessThan(0.05);
  });

  it('never returns a side under 32', () => {
    expect(firstRefSize({ width: 100_000, height: 1 }, 256).height).toBe(32);
  });
});

describe('the variants of a manifest', () => {
  const manifest = ManifestSchema.parse(qwenImage21Manifest);
  const sha = (role: string, id: string): string | undefined =>
    manifest.sources?.[role]?.variants.find((one) => one.id === id)?.sha256;

  describe('roleVariant', () => {
    it('gives the named variant, else the default of the role', () => {
      expect(roleVariant(manifest, 'diffusion', 'int4_convrot').label).toBe('INT4');
      expect(roleVariant(manifest, 'diffusion').id).toBe('int8_convrot');
      expect(roleVariant(manifest, 'diffusion', undefined).id).toBe('int8_convrot');
      expect(roleVariant(manifest, 'vae').id).toBe('bf16');
    });

    it('falls back to the default for an id the role does not have', () => {
      expect(roleVariant(manifest, 'diffusion', 'gguf_q4').id).toBe('int8_convrot');
      expect(roleVariant(manifest, 'textEncoder', 'int4_convrot').id).toBe('int8_convrot');
    });

    it('throws for a role the manifest does not have, and for a manifest with no sources', () => {
      expect(() => roleVariant(manifest, 'refiner')).toThrow(/sources\.refiner/);
      expect(() => roleVariant({}, 'diffusion')).toThrow(/sources\.diffusion/);
    });
  });

  describe('resolveModelFiles', () => {
    it('resolves every role to its default with the sha256 of that file', () => {
      expect(resolveModelFiles(manifest)).toEqual({
        diffusion: { variant: 'int8_convrot', sha256: sha('diffusion', 'int8_convrot') },
        textEncoder: { variant: 'int8_convrot', sha256: sha('textEncoder', 'int8_convrot') },
        vae: { variant: 'bf16', sha256: sha('vae', 'bf16') },
      });
    });

    it('takes the chosen variant per role and keeps the defaults of the rest', () => {
      expect(
        resolveModelFiles(manifest, { diffusion: 'int4_convrot', textEncoder: 'bf16' }),
      ).toEqual({
        diffusion: { variant: 'int4_convrot', sha256: sha('diffusion', 'int4_convrot') },
        textEncoder: { variant: 'bf16', sha256: sha('textEncoder', 'bf16') },
        vae: { variant: 'bf16', sha256: sha('vae', 'bf16') },
      });
    });

    it('turns a stale id or a role the manifest lacks into the default, never an error', () => {
      const stale = resolveModelFiles(manifest, { diffusion: 'removed', refiner: 'x' });
      expect(stale).toEqual(resolveModelFiles(manifest));
      expect(stale).not.toHaveProperty('refiner');
    });

    it('is undefined for a manifest with no sources, so the job carries no files', () => {
      const stub = ManifestSchema.parse(KREA_2_TURBO);
      expect(resolveModelFiles(stub)).toBeUndefined();
      expect(resolveModelFiles(stub, { diffusion: 'bf16' })).toBeUndefined();
    });
  });

  describe('canRunOnCpu', () => {
    it('is false while no text encoder variant has cpu, true once one has', () => {
      expect(canRunOnCpu(manifest)).toBe(false);
      const base = structuredClone(qwenImage21Manifest) as {
        sources: { textEncoder: { variants: Record<string, unknown>[] } };
      };
      base.sources.textEncoder.variants[0] = { ...base.sources.textEncoder.variants[0], cpu: true };
      expect(canRunOnCpu(ManifestSchema.parse(base))).toBe(true);
    });

    it('is false for a manifest with no sources', () => {
      expect(canRunOnCpu(ManifestSchema.parse(KREA_2_TURBO))).toBe(false);
    });
  });
});
