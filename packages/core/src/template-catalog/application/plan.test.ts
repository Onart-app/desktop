import { describe, expect, it } from 'vitest';

import { fakeRepo, fakeRepoLookup, FAKE_COMMIT } from '../testing/index.ts';
import { planRoles } from './plan.ts';

import type { BoundFile } from '../domain/bind.ts';
import type { RepoView } from '../domain/files.ts';

const sha = (digit: string): string => digit.repeat(64);
const COMMIT = FAKE_COMMIT;
const repo = (id: string, files: RepoView['files']): RepoView => fakeRepo(id, files);

const MAIN = repo('Comfy-Org/main', [
  { path: 'split_files/diffusion_models/m_bf16.safetensors', bytes: 300, sha256: sha('1') },
  {
    path: 'split_files/diffusion_models/m_int8_convrot.safetensors',
    bytes: 150,
    sha256: sha('2'),
  },
  { path: 'split_files/diffusion_models/m_fp8_scaled.safetensors', bytes: 160, sha256: sha('3') },
  { path: 'split_files/text_encoders/te.safetensors', bytes: 80, sha256: sha('4') },
  { path: 'split_files/vae/ae.safetensors', bytes: 30, sha256: sha('5') },
]);
const COMMUNITY = repo('someone/community', [
  { path: 'x/m_q_fp16.safetensors', bytes: 200, sha256: sha('6') },
  { path: 'x/m_q_int4.safetensors', bytes: 90, sha256: sha('7') },
]);

const lookup = fakeRepoLookup([MAIN, COMMUNITY]);

const file = (role: string, repoId: string, path: string, directory: string): BoundFile => ({
  role,
  node: '1',
  input: 'x',
  name: path.slice(path.lastIndexOf('/') + 1),
  url: `https://huggingface.co/${repoId}/resolve/main/${path}?download=true`,
  directory,
});

const diffusion = file(
  'diffusion',
  'Comfy-Org/main',
  'split_files/diffusion_models/m_bf16.safetensors',
  'diffusion_models',
);
const encoder = file(
  'textEncoder',
  'Comfy-Org/main',
  'split_files/text_encoders/te.safetensors',
  'text_encoders',
);
const vae = file('vae', 'Comfy-Org/main', 'split_files/vae/ae.safetensors', 'vae');

describe('planRoles', () => {
  it('places a second loader of a kind (a numbered role) in that kind of folder', async () => {
    const second = { ...diffusion, role: 'diffusion2' };
    const [plan] = await planRoles({ lookup, known: [], review: {} }, [second], []);
    expect(plan?.folder).toBe('diffusion_models');
  });

  it('pins each file, offers quant siblings as variants (never flagged untested) and orders them by size, the template file default', async () => {
    const [plan] = await planRoles({ lookup, known: [], review: {} }, [diffusion], []);
    expect(plan?.folder).toBe('diffusion_models');
    expect(plan?.default).toBe('bf16');
    expect(plan?.variants.map((v) => [v.id, v.bytes, v.origin])).toEqual([
      ['bf16', 300, 'official'],
      ['fp8_scaled', 160, 'official'],
      ['int8_convrot', 150, 'official'],
    ]);
    expect(plan?.variants[0]?.url).toBe(
      `https://huggingface.co/Comfy-Org/main/resolve/${COMMIT}/split_files/diffusion_models/m_bf16.safetensors`,
    );
  });

  it('skips a named sibling, and notes a skipSiblings name that matched no sibling without failing the plan', async () => {
    const notes: string[] = [];
    const skip = (names: string[]) => ({
      lookup,
      known: [],
      review: { skipSiblings: names },
      note: (line: string) => notes.push(line),
    });
    const [plan] = await planRoles(skip(['m_int8_convrot.safetensors']), [diffusion], []);
    expect(plan?.variants.map((v) => v.id)).toEqual(['bf16', 'fp8_scaled']);
    expect(notes).toEqual([]);
    const [stale] = await planRoles(skip(['M_INT8_convrot.safetensors']), [diffusion], []);
    expect(stale?.variants.length).toBeGreaterThan(0);
    expect(notes).toHaveLength(1);
  });

  it('makes the loader file of an extra template a variant beside the siblings', async () => {
    const extra = file(
      'diffusion',
      'Comfy-Org/main',
      'split_files/diffusion_models/m_int8_convrot.safetensors',
      'diffusion_models',
    );
    const [plan] = await planRoles(
      { lookup, known: [], review: {} },
      [diffusion],
      [extra, encoder],
    );
    expect(plan?.variants.map((v) => v.id)).toEqual(['bf16', 'fp8_scaled', 'int8_convrot']);
    expect(plan?.variants.some((v) => 'experimental' in v)).toBe(false);
  });

  it('marks a file of another maker community and keeps the default official', async () => {
    const extra = file(
      'diffusion',
      'someone/community',
      'x/m_q_fp16.safetensors',
      'diffusion_models',
    );
    const [plan] = await planRoles({ lookup, known: [], review: {} }, [diffusion], [extra]);
    expect(plan?.variants.find((v) => v.id === 'fp16')?.origin).toBe('official'); // a template file counts as official
    const sibling = plan?.variants.find((v) => v.id === 'int4');
    expect(sibling?.origin).toBe('community');
    expect(sibling).not.toHaveProperty('experimental');
    expect(plan?.variants.find((v) => v.id === plan.default)?.origin).toBe('official');
  });

  it('counts a sibling in the same repo as the template file as official, not only the ComfyUI repack', async () => {
    const own = file(
      'diffusion',
      'someone/community',
      'x/m_q_fp16.safetensors',
      'diffusion_models',
    );
    const [plan] = await planRoles({ lookup, known: [], review: {} }, [own], []);
    expect(plan?.variants.map((v) => [v.id, v.origin])).toEqual([
      ['fp16', 'official'],
      ['int4', 'official'],
    ]);
  });

  it('tags a file in a 4-bit float format with the card generation it needs, and no other', async () => {
    const fp4 = repo('Comfy-Org/fp4', [
      { path: 'd/m_nvfp4.safetensors', bytes: 40, sha256: sha('8') },
      { path: 'd/m_other.safetensors', bytes: 50, sha256: sha('9') },
    ]);
    const lookupFp4 = fakeRepoLookup([fp4]);
    const named = (path: string) => file('diffusion', 'Comfy-Org/fp4', path, 'diffusion_models');
    const [plan] = await planRoles(
      { lookup: lookupFp4, known: [], review: {} },
      [named('d/m_nvfp4.safetensors')],
      [],
    );
    expect(plan?.variants[0]?.minComputeCap).toBe(10);
    const [plain] = await planRoles(
      { lookup: lookupFp4, known: [], review: {} },
      [named('d/m_other.safetensors')],
      [],
    );
    expect(plain?.variants[0]).not.toHaveProperty('minComputeCap');
  });

  it('plans a role with one file as one variant named base, or by the review', async () => {
    const plans = await planRoles(
      {
        lookup,
        known: [],
        review: { variants: { 'te.safetensors': { id: 'bf16', label: 'BF16' } } },
      },
      [encoder, vae],
      [],
    );
    expect(plans.map((p) => [p.role, p.default, p.variants.map((v) => v.label)])).toEqual([
      ['textEncoder', 'bf16', ['BF16']],
      ['vae', 'base', ['Base']],
    ]);
  });

  it('puts a role in <folder>/<owner>__<repo> when a file of the same name and another sha256 is already placed', async () => {
    const known = [{ folder: 'vae', name: 'ae.safetensors', sha256: sha('9'), owner: 'older' }];
    const [plan] = await planRoles({ lookup, known, review: {} }, [vae], []);
    expect(plan?.folder).toBe('vae/Comfy-Org__main');
    const same = [{ folder: 'vae', name: 'ae.safetensors', sha256: sha('5'), owner: 'older' }];
    expect((await planRoles({ lookup, known: same, review: {} }, [vae], []))[0]?.folder).toBe(
      'vae',
    );
  });

  it('refuses two files that get one variant id, and a loader name the URL does not end in', async () => {
    const clash = file(
      'diffusion',
      'someone/community',
      'x/m_q_fp16.safetensors',
      'diffusion_models',
    );
    const twin = { ...clash, name: 'm_q_fp16.safetensors' };
    const other = file(
      'diffusion',
      'Comfy-Org/main',
      'split_files/diffusion_models/m_fp8_scaled.safetensors',
      'diffusion_models',
    );
    await expect(
      planRoles(
        {
          lookup,
          known: [],
          review: { variants: { 'm_q_fp16.safetensors': { id: 'bf16', label: 'x' } } },
        },
        [diffusion],
        [twin, other],
      ),
    ).rejects.toThrow(/same variant id/);
    await expect(
      planRoles(
        { lookup, known: [], review: {} },
        [{ ...diffusion, name: 'else.safetensors' }],
        [],
      ),
    ).rejects.toThrow(/ends in m_bf16/);
  });

  it('refuses a gated repo', async () => {
    const gated = (): Promise<RepoView> => Promise.resolve({ ...MAIN, gated: true });
    await expect(
      planRoles({ lookup: gated, known: [], review: {} }, [diffusion], []),
    ).rejects.toThrow(/gated/);
  });
});
