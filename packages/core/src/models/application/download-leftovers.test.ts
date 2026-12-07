import { describe, expect, it } from 'vitest';

import { makeMemoryPartFiles, makeMemorySplitSetFiles } from '../../testing/index.ts';
import { makeDownloadLeftovers } from './download-leftovers.ts';

import type { ModelTarget } from '../domain/targets.ts';

const ROOT = 'E:\\Models';
const SHA = 'a'.repeat(64);

const TARGETS: ModelTarget[] = [
  {
    id: 'fake-model',
    kind: 'model',
    files: [
      {
        role: 'diffusion',
        variant: {
          id: 'q8',
          label: 'Q8',
          origin: 'official',
          cpu: false,
          default: true,
          chosen: true,
        },
        name: 'big.safetensors',
        folder: 'diffusion_models',
        bytes: 1000,
        sha256: SHA,
      },
      { role: 'vae', name: 'vae.safetensors', folder: 'vae', bytes: 50, sha256: SHA },
    ],
  },
  {
    id: 'upscale',
    kind: 'postprocess',
    files: [{ role: 'upscale', name: 'up.pth', folder: 'upscale_models', bytes: 80, sha256: SHA }],
  },
];

const setup = (root: string | null = ROOT) => {
  const parts = makeMemoryPartFiles();
  const sets = makeMemorySplitSetFiles();
  const leftovers = makeDownloadLeftovers({
    parts,
    sets,
    root: () => root ?? undefined,
    targets: () => TARGETS,
    label: (target) => (target === 'fake-model' ? 'Fake model' : undefined),
  });
  return { parts, sets, leftovers };
};

describe('download leftovers', () => {
  it('lists the .part of a model file, a post-processing file and a Hugging Face file, with what they are', async () => {
    const { parts, leftovers } = setup();
    parts.put(ROOT, 'diffusion_models/big.safetensors', 400);
    parts.put(ROOT, 'upscale_models/up.pth', 30);
    parts.put(ROOT, 'loras/hf/acme/ink/styles/wash.safetensors', 90);
    parts.put(ROOT, 'llm/hf/acme/chat-GGUF/chat-Q4.gguf', 70);

    expect(await leftovers.list()).toEqual([
      {
        catalog: 'models',
        target: 'fake-model',
        role: 'diffusion',
        variant: 'q8',
        modelName: 'Fake model',
        name: 'big.safetensors',
        received: 400,
        total: 1000,
      },
      {
        catalog: 'models',
        target: 'upscale',
        role: 'upscale',
        name: 'up.pth',
        received: 30,
        total: 80,
      },
      {
        catalog: 'loras',
        repo: 'acme/ink',
        path: 'styles/wash.safetensors',
        name: 'hf\\acme\\ink\\styles\\wash.safetensors',
        received: 90,
      },
      {
        catalog: 'llm',
        repo: 'acme/chat-GGUF',
        path: 'chat-Q4.gguf',
        name: 'hf/acme/chat-GGUF/chat-Q4.gguf',
        received: 70,
      },
    ]);
  });

  it('leaves out an empty .part, a file nobody downloads and a Hugging Face .part in a place the download would not use', async () => {
    const { parts, leftovers } = setup();
    parts.put(ROOT, 'vae/vae.safetensors', 0);
    parts.put(ROOT, 'vae/stranger.safetensors', 500);
    parts.put(ROOT, 'loras/hf/acme/x.safetensors', 50); // no repo folder
    parts.put(ROOT, 'loras/hf/acme/ink/notes.txt', 50); // not a LoRA file
    parts.put(ROOT, 'llm/hf/acme/chat/model.safetensors', 50); // not a GGUF file

    expect(await leftovers.list()).toEqual([]);
  });

  it('lists nothing while no model root is writable', async () => {
    const { parts, leftovers } = setup(null);
    parts.put(ROOT, 'vae/vae.safetensors', 10);

    expect(await leftovers.list()).toEqual([]);
  });

  it('deletes the .part of the file it names and answers the bytes it held, and nothing else', async () => {
    const { parts, leftovers } = setup();
    parts.put(ROOT, 'vae/vae.safetensors', 25);
    parts.put(ROOT, 'diffusion_models/big.safetensors', 400);
    parts.put(ROOT, 'loras/hf/acme/ink/wash.safetensors', 90);

    expect(await leftovers.remove({ catalog: 'models', target: 'fake-model', role: 'vae' })).toBe(
      25,
    );
    expect(
      await leftovers.remove({ catalog: 'loras', repo: 'acme/ink', path: 'wash.safetensors' }),
    ).toBe(90);

    expect(parts.removed).toEqual([
      `${ROOT}|vae/vae.safetensors`,
      `${ROOT}|loras/hf/acme/ink/wash.safetensors`,
    ]);
    expect((await leftovers.list()).map((one) => one.catalog)).toEqual(['models']);
  });

  it('keeps the .part when the check right before the delete refuses (a download queued in the gap)', async () => {
    const { parts, leftovers } = setup();
    parts.put(ROOT, 'vae/vae.safetensors', 25);

    await expect(
      leftovers.remove({ catalog: 'models', target: 'fake-model', role: 'vae' }, () => {
        throw new Error('queued');
      }),
    ).rejects.toThrow('queued');

    expect(parts.removed).toEqual([]);
    expect(await leftovers.list()).toHaveLength(1);
  });

  it('refuses a file with no leftover, a file nobody downloads and a path that climbs out', async () => {
    const { parts, leftovers } = setup();
    parts.put(ROOT, 'vae/stranger.safetensors', 500);

    for (const file of [
      { catalog: 'models', target: 'fake-model', role: 'vae' },
      { catalog: 'models', target: 'fake-model', role: 'diffusion' },
      { catalog: 'models', target: 'nobody', role: 'vae' },
      { catalog: 'loras', repo: 'acme/ink', path: '../../escape.safetensors' },
    ] as const) {
      await expect(leftovers.remove(file)).rejects.toMatchObject({
        code: 'NOT_FOUND',
        details: { reason: 'no-leftover' },
      });
    }
    expect(parts.removed).toEqual([]);
  });
});

describe('the finished parts of a split download that never became a model', () => {
  const REPO = 'acme/chat-GGUF';
  const FOLDER = 'llm/hf/acme/chat-GGUF';
  /** The set's first part as `llm.download` names it, and as the leftover and its delete name the set. */
  const SET = {
    catalog: 'llm',
    repo: REPO,
    path: 'chat-Q4-00001-of-00004.gguf',
    set: true,
  } as const;

  it('are one leftover with the repo, the parts and their size, beside the .part of the part that failed, and go on a press: those parts and no other', async () => {
    const { parts, sets, leftovers } = setup();
    sets.put(ROOT, `${FOLDER}/chat-Q4-00001-of-00004.gguf`, 100, REPO);
    sets.put(ROOT, `${FOLDER}/chat-Q4-00002-of-00004.gguf`, 120, REPO);
    sets.put(ROOT, `${FOLDER}/chat-Q4-00003-of-00004.gguf`, 90); // his own, no origin: never his to lose here
    sets.put(ROOT, `${FOLDER}/mmproj-F16.gguf`, 7, REPO);
    parts.put(ROOT, `${FOLDER}/chat-Q4-00004-of-00004.gguf`, 60);

    expect(await leftovers.list()).toEqual([
      {
        catalog: 'llm',
        repo: REPO,
        path: 'chat-Q4-00004-of-00004.gguf',
        name: 'hf/acme/chat-GGUF/chat-Q4-00004-of-00004.gguf',
        received: 60,
      },
      { ...SET, name: 'chat-Q4', received: 220, parts: 2, of: 4 },
    ]);

    expect(await leftovers.remove(SET)).toBe(220);
    expect(sets.removed).toEqual([
      `${ROOT}|${FOLDER}/chat-Q4-00001-of-00004.gguf`,
      `${ROOT}|${FOLDER}/chat-Q4-00002-of-00004.gguf`,
    ]);
    expect(parts.removed).toEqual([]);
    expect(await leftovers.list()).toHaveLength(1);
  });

  it('are none when the set is whole, a part of his own completes it, no origin names them or they lie where the download would not put them', async () => {
    const { sets, leftovers } = setup();
    for (const at of [1, 2, 3]) {
      sets.put(ROOT, `${FOLDER}/whole-0000${String(at)}-of-00003.gguf`, 10, REPO);
    }
    sets.put(ROOT, `${FOLDER}/done-00001-of-00002.gguf`, 10, REPO);
    sets.put(ROOT, `${FOLDER}/done-00002-of-00002.gguf`, 10); // his own part completes it
    sets.put(ROOT, 'llm/hf/acme/hand-GGUF/hand-00001-of-00002.gguf', 10); // no origin
    sets.put(ROOT, 'llm/mine/moved-00001-of-00002.gguf', 10, REPO); // not where the download saves
    sets.put('E:\\Other', `${FOLDER}/elsewhere-00001-of-00002.gguf`, 10, REPO); // another root

    expect(await leftovers.list()).toEqual([]);
    await expect(
      leftovers.remove({ ...SET, path: 'hand-00001-of-00002.gguf' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(sets.removed).toEqual([]);
  });
});
