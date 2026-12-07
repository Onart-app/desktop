import { describe, expect, it } from 'vitest';

import { makeInstalledView } from './file-view.ts';

import type { HubLoraFile } from '../domain/files.ts';
import type { LoraEntry } from '@onart/contracts';

const REPO = 'owner/Ink-Repo';
const NAME = 'hf\\owner\\Ink-Repo\\lora.safetensors';
const SHA_NEW = 'a'.repeat(64);
const SHA_OLD = 'b'.repeat(64);

const file: HubLoraFile = { path: 'lora.safetensors', bytes: 5_000, sha256: SHA_NEW };

const entry = (patch: Partial<LoraEntry>): LoraEntry => ({
  name: NAME,
  sha256: null,
  sizeBytes: 5_000,
  modifiedAt: '2026-10-18T10:00:00.000Z',
  path: { win: `C:\\${NAME}`, wsl: `/mnt/c/${NAME}` },
  compatibility: 'compatible',
  triggerWords: [],
  label: 'Ink-Repo',
  triggerSource: null,
  ...patch,
});

describe('the installed view', () => {
  it('counts the same hash under any name as installed', () => {
    const view = makeInstalledView([entry({ name: 'mine.safetensors', sha256: SHA_NEW })]);

    expect(view.nameOf(REPO, file)).toBe('mine.safetensors');
    expect(view.outdatedOf(REPO, file)).toBeUndefined();
  });

  it('counts the planned path at the same size as installed while its hash is unknown', () => {
    const view = makeInstalledView([entry({ sha256: null })]);

    expect(view.nameOf(REPO, file)).toBe(NAME);
    expect(view.outdatedOf(REPO, file)).toBeUndefined();
  });

  it('counts a file placed by hand with the repo file’s name and size as installed while its hash is unknown', () => {
    const placed = entry({ name: 'mine\\LORA.safetensors', sha256: null });

    expect(makeInstalledView([placed]).nameOf(REPO, file)).toBe(placed.name);
    expect(makeInstalledView([{ ...placed, sizeBytes: 1 }]).nameOf(REPO, file)).toBeUndefined();
    expect(
      makeInstalledView([
        {
          ...placed,
          origin: {
            repo: 'c/d',
            revision: 'main',
            path: 'lora.safetensors',
            url: 'https://example.test/x',
          },
        },
      ]).nameOf(REPO, file),
    ).toBeUndefined();
  });

  it('does not count the planned path at another size', () => {
    const view = makeInstalledView([entry({ sha256: null, sizeBytes: 4_000 })]);

    expect(view.nameOf(REPO, file)).toBeUndefined();
    expect(view.outdatedOf(REPO, file)).toBeUndefined();
  });

  it('calls the planned path with another known hash outdated, even at the same size', () => {
    const view = makeInstalledView([entry({ sha256: SHA_OLD })]);

    expect(view.nameOf(REPO, file)).toBeUndefined();
    expect(view.outdatedOf(REPO, file)).toBe(NAME);
  });
});
