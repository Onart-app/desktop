/**
 * The committed entries' knobs: read from each entry's own graph over the pinned node list, with no code per model. The
 * reading the importer stored equals the reading of the full node list and of the shipped fixture, and the names and defaults are
 * pinned, so a rule that moves one is seen here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { KNOB_SPLICES } from '../../adapters/comfy-template/src/knob-splices.ts';
import { knobsOf } from '../../packages/core/src/template-catalog/index.ts';
import { seededEntries } from './testing.ts';

import type { TemplateEntry } from '../../packages/contracts/src/index.ts';

const PACKAGE = join(import.meta.dirname, '..', '..', 'adapters', 'comfy-template');
const read = (...parts: string[]): unknown =>
  JSON.parse(readFileSync(join(PACKAGE, ...parts), 'utf8'));

const nodeList = read('node-lists', 'object-info-v0.44.2.json') as {
  specs: Parameters<typeof knobsOf>[2];
};
const fixture = read('src', 'fixtures', 'object-info.json') as typeof nodeList;
const splicesOf = (entry: TemplateEntry) =>
  KNOB_SPLICES[entry.manifest.catalog?.template?.name ?? ''];

describe('the committed entries', () => {
  const entries = seededEntries();

  it.each(entries.map((entry) => [entry.manifest.id, entry] as const))(
    '%s stores the knobs its graph reads as, over either node list',
    (_id, entry) => {
      const full = knobsOf(entry.graph, entry.bindings, nodeList.specs, splicesOf(entry));
      expect(full.knobs).toEqual(entry.manifest.knobs ?? {});
      expect(full.bindings).toEqual(entry.bindings.knobs ?? {});
      expect(knobsOf(entry.graph, entry.bindings, fixture.specs, splicesOf(entry))).toEqual(full);
    },
  );

  it('offers the knobs the graphs hold and no more: shift, a fixed guider and the spliced FLUX guidance', () => {
    const names = Object.fromEntries(
      entries.map((entry) => [
        entry.manifest.id,
        Object.entries(entry.manifest.knobs ?? {}).map(
          ([name, knob]) => `${name}=${String(knob.default)}`,
        ),
      ]),
    );
    expect(names).toEqual({
      'anima-preview': [],
      'flux1-dev': ['guidance=3.5'],
      'flux1-krea-dev': ['guidance=3.5'],
      'flux1-schnell': [],
      'hidream-i1-dev': ['shift=6'],
      'hidream-i1-fast': ['shift=3'],
      'hidream-i1-full': ['shift=3'],
      'image-qwen-image-2-1-turbo-t2i': [],
      omnigen2: ['cfg_cond2_negative=2', 'style=regular'],
      'ovis-image': ['shift=3'],
      'qwen-image-2.1': [],
      'sd35-large': [],
      'sdxl-base': [],
      'sdxl-turbo': [],
      'z-image-turbo': ['shift=3'],
    });
  });

  it('leaves what a job value or a loader owns frozen, and reads nothing without a node list', () => {
    const flux = entries.find((entry) => entry.manifest.id === 'flux1-schnell');
    expect(flux).toBeDefined();
    if (flux !== undefined) {
      expect(knobsOf(flux.graph, flux.bindings, nodeList.specs).knobs).toEqual({});
      expect(knobsOf(flux.graph, flux.bindings, undefined)).toEqual({ knobs: {}, bindings: {} });
    }
  });
});
