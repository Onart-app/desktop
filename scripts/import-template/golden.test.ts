/**
 * The golden proof of the converter: each committed catalog entry is rebuilt from its template, and the graph, the bindings and the
 * graph's hash come out as committed. A changed hash is a changed frame, so a converter change that moves one is wrong; never
 * update an entry's pin here.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { canonicalGraph } from '../../packages/contracts/src/index.ts';
import { bindGraph, convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import { loadFixture, seededEntry } from './testing.ts';

import type { ComfyGraph, Manifest, TemplateBindings } from '../../packages/contracts/src/index.ts';
import type { UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';

const ENTRIES = join(import.meta.dirname, '..', '..', 'adapters', 'comfy-template', 'entries');
const TEMPLATES = join(import.meta.dirname, 'fixtures', 'templates');

interface Committed {
  readonly manifest: Manifest;
  readonly graph: ComfyGraph;
  readonly bindings: TemplateBindings;
  readonly graphSha256: string;
}

const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const fixture = loadFixture();

describe.each(readdirSync(ENTRIES))('the entry %s', (id) => {
  const entry = seededEntry(id) as Committed;
  const template = entry.manifest.catalog?.template?.name ?? '';

  it('is rebuilt from its template with the committed graph, bindings and hash', () => {
    const converted = convertWorkflow(
      read(join(TEMPLATES, `${template}.json`)) as UiWorkflow,
      fixture,
    );
    expect(converted.ok).toBe(true);
    const bound = converted.ok ? bindGraph(converted.value, fixture.specs) : undefined;
    expect(bound?.ok).toBe(true);
    if (bound?.ok !== true) {
      return;
    }
    expect(bound.value.graph).toEqual(entry.graph);
    // the knobs are read from the graph by `knobsOf` (entries-knobs.test.ts), not by the binder
    expect({ ...bound.value.bindings, knobs: entry.bindings.knobs }).toEqual(entry.bindings);
    expect(createHash('sha256').update(canonicalGraph(bound.value.graph)).digest('hex')).toBe(
      entry.graphSha256,
    );
  });
});
