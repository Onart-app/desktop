import { describe, expect, it } from 'vitest';

import { loraCard, loraRowView } from './row-view.ts';

import type { HubFile, HubRepo } from '@onart/contracts';

const repo = (name: string, over: Partial<HubRepo> = {}): HubRepo => ({
  repo: `acme/${name}`,
  author: 'acme',
  name,
  provider: 'huggingface',
  likes: 1200,
  downloads: 48,
  kind: 'image',
  nsfw: false,
  fileCount: 1,
  installed: false,
  ...over,
});

const file = (path: string): HubFile => ({
  path,
  bytes: 5 * 1024 ** 2,
  sha256: 'a'.repeat(64),
  compatibility: 'compatible',
  state: { state: 'missing' },
});

/** A figure as the eye reads it: the no-break spaces of `Intl` and of the sizes are plain. */
const plain = (text: string | null | undefined): string | null | undefined =>
  text?.replaceAll('\u00a0', ' ');

describe('loraRowView', () => {
  it('gives the same objects for the same repo, so a page appended draws no card again', () => {
    const one = repo('x');
    expect(loraRowView(one)).toBe(loraRowView(one));
    expect(loraRowView(repo('x'))).not.toBe(loraRowView(one));
  });
});

describe('loraCard', () => {
  const ctx = { failures: {}, phone: false };

  it('acts on the one file of a repo and holds no button for a repo of several', () => {
    const one = loraCard(repo('one', { files: [file('a.safetensors')] }), ctx);
    expect([one.file, one.action, plain(one.size)]).toEqual(['a.safetensors', 'download', '5,0MB']);
    const many = loraCard(
      repo('many', { fileCount: 2, files: [file('a.safetensors'), file('b.safetensors')] }),
      ctx,
    );
    expect([many.file, many.action]).toEqual([undefined, null]);
  });

  it('lists the catalog names of the files that are here, for the card’s «Видалити»', () => {
    const here: HubFile = {
      ...file('a.safetensors'),
      state: { state: 'present', name: 'hf\\a.safetensors' },
    };
    expect(loraCard(repo('x', { files: [here, file('b.safetensors')] }), ctx).here).toEqual([
      'hf\\a.safetensors',
    ]);
    expect(loraCard(repo('y'), ctx).here).toEqual([]);
  });
});

describe('the base model on the card of a Civitai repo', () => {
  const civitai = (over: Partial<HubRepo> = {}): HubRepo =>
    repo('7', { repo: 'civitai/7', provider: 'civitai', base: 'SDXL 1.0', ...over });

  it('is the fact a file of his own shows, first, with the repo’s own facts one place on', () => {
    const own = loraRowView(
      repo('own', {
        provider: 'local',
        local: {
          name: 'own.safetensors',
          sizeBytes: 1,
          compatibility: 'compatible',
          triggerWords: [],
          base: 'SDXL 1.0',
        },
      }),
    ).facts;
    const facts = loraRowView(civitai()).facts;

    expect(facts[0]).toEqual(own[0]);
    expect(facts[0]).toMatchObject({ icon: 'lora', text: 'SDXL 1.0' });
    expect(facts.map((fact) => [fact.icon, fact.slot])).toEqual([
      ['lora', 1],
      ['author', 2],
    ]);
  });

  it('is absent for a Hugging Face repo, which names none', () => {
    expect(loraRowView(repo('x')).facts.map((fact) => fact.icon)).toEqual(['author']);
  });
});
