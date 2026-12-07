import { ManifestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { withRuleSteps } from '../domain/entry-profiles.ts';
import { fileEntry } from './file-entry.ts';
import { entryKey } from './join-entries.ts';

import type { FileRun } from './file-entry.ts';
import type { Manifest, TemplateEntry } from '@onart/contracts';

/** A derived entry as the catalog stores it: one step count in all three profiles (as before the rule), the reviewed wide range. */
const manifestOf = (steps: number, range: [number, number]): Manifest =>
  ManifestSchema.parse({
    id: 'derived-model',
    version: '1.0.0',
    label: 'Derived',
    engine: 'comfy',
    license: { name: 'MIT', commercial: 'yes' },
    modes: { t2i: { label: 'Text' } },
    features: { negative: false, transparent: false, seed: true },
    defaults: { steps, cfg: 5, sampler: 'euler', scheduler: 'simple' },
    advanced: { steps: range },
    sources: {
      checkpoint: {
        folder: 'checkpoints',
        default: 'a',
        variants: [
          {
            id: 'a',
            label: 'A',
            url: `https://huggingface.co/acme/m/resolve/${'a'.repeat(40)}/m.safetensors`,
            bytes: 10,
            sha256: 'b'.repeat(64),
            origin: 'official',
          },
        ],
      },
    },
    catalog: {
      source: 'local',
      maker: 'Acme',
      description: 'x',
      rank: 1,
      defaultsSource: 'template',
      roles: { checkpoint: 'checkpoint' },
    },
    profiles: {
      sketch: { label: 'S', longSide: 768, steps },
      standard: { label: 'M', longSide: 1024, steps },
      detail: { label: 'L', longSide: 1536, steps },
    },
  });

const entryOf = (manifest: Manifest): TemplateEntry => ({
  manifest,
  graph: {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'm.safetensors' } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: '' } },
    '9': { class_type: 'SaveImage', inputs: {} },
  },
  bindings: {
    output: '9',
    positive: { node: '2', input: 'text' },
    size: [],
    files: { checkpoint: { node: '1', input: 'ckpt_name' } },
  },
  graphSha256: 'c'.repeat(64),
});

const stepsOf = (entry: TemplateEntry | undefined): (number | undefined)[] =>
  entry === undefined
    ? []
    : [
        entry.manifest.profiles.sketch.steps,
        entry.manifest.profiles.standard.steps,
        entry.manifest.profiles.detail.steps,
      ];

/** Files `fresh` over `stored` of the same graph the way a refresh does, and returns the entry the refresh keeps. */
function refreshed(stored: TemplateEntry, fresh: TemplateEntry): TemplateEntry | undefined {
  const map = new Map<string, TemplateEntry>();
  const run = {
    deps: { overlay: {}, fixture: {} },
    made: new Map<string, TemplateEntry>(),
    refreshed: map,
  } as unknown as FileRun;
  fileEntry(run, stored, fresh, { alpha: undefined, signature: undefined });
  return map.get(entryKey(fresh));
}

describe('a stored model of an unchanged graph', () => {
  it('takes the three profiles’ steps by the one rule, within its range', () => {
    const stored = entryOf(manifestOf(30, [1, 60]));
    const freshManifest = manifestOf(30, [1, 60]);
    const fresh = entryOf({
      ...freshManifest,
      profiles: withRuleSteps(freshManifest.profiles, 30, [1, 60]),
    });
    expect(stepsOf(refreshed(stored, fresh))).toEqual([15, 30, 45]);
  });

  it('runs a distilled count alone in all three, and its range is that count', () => {
    const stored = entryOf(manifestOf(30, [1, 60]));
    const freshManifest = manifestOf(8, [8, 8]);
    const fresh = entryOf({
      ...freshManifest,
      profiles: withRuleSteps(freshManifest.profiles, 8, [8, 8]),
    });
    const kept = refreshed(stored, fresh);
    expect(stepsOf(kept)).toEqual([8, 8, 8]);
    expect(kept?.manifest.advanced?.steps).toEqual([8, 8]);
    expect(kept?.manifest.defaults.steps).toBe(8);
  });
});
