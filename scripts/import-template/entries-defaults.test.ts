/**
 * Review of the committed entries against the research's hand-read defaults: the proposal the importer made, as
 * it sits in each entry's manifest, equals the row of the entry's template. The catalog template and its review file agree.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultsRowOf } from './research-set.ts';
import { parseReview } from './review.ts';
import { seededEntry } from './testing.ts';

import type { Manifest } from '../../packages/contracts/src/index.ts';

const ENTRIES = join(import.meta.dirname, '..', '..', 'adapters', 'comfy-template', 'entries');
const ids = readdirSync(ENTRIES);

const read = (id: string, file: string): unknown =>
  JSON.parse(readFileSync(join(ENTRIES, id, file), 'utf8'));

/** What differs between an entry's manifest and its review file. */
const reviewFaults = (
  id: string,
  review: ReturnType<typeof parseReview>,
  manifest: Manifest,
): string[] => {
  const faults: string[] = [];
  if (review.id !== id || manifest.id !== id)
    faults.push('the review or the manifest names another entry');
  if (manifest.catalog?.template?.name !== review.template)
    faults.push("the catalog template is not the review's");
  if (
    manifest.license.name !== review.license.name ||
    manifest.license.commercial !== review.license.commercial
  )
    faults.push('the license differs from the review');
  if (manifest.catalog?.defaultsSource !== review.defaultsSource)
    faults.push('the defaults source differs from the review');
  return faults;
};

/** The entries whose «Стандарт» long side is the review's own, not the template's native size. */
const REVIEWED_STANDARD: Record<string, number> = {
  'qwen-image-2.1': 1280,
  'image-qwen-image-2-1-turbo-t2i': 1280,
};

/** What differs between an entry's defaults and the hand-read row of its template. */
const rowFaults = (manifest: Manifest, template: string): string[] => {
  const row = defaultsRowOf(template);
  if (row === undefined) return [`no hand-read row for the template ${template}`];
  const { steps, cfg, sampler, scheduler } = manifest.defaults;
  const defaults = { steps, cfg, sampler, scheduler };
  const hand = { steps: row.steps, cfg: row.cfg, sampler: row.sampler, scheduler: row.scheduler };
  const faults: string[] = [];
  if (JSON.stringify(defaults) !== JSON.stringify(hand))
    faults.push('the defaults differ from the hand-read row');
  if (
    manifest.profiles.standard.longSide !==
    (REVIEWED_STANDARD[manifest.id] ?? Math.max(row.width, row.height))
  )
    faults.push('the standard long side differs from the row');
  return faults;
};

/** What is wrong with one committed entry against its review and the hand-read row of its template. */
const faultsOf = (id: string): string[] => {
  const review = parseReview(read(id, 'review.json'));
  const { manifest } = seededEntry(id) as { manifest: Manifest };
  return [...reviewFaults(id, review, manifest), ...rowFaults(manifest, review.template)];
};

describe('the committed entries', () => {
  it('each is reviewed, has the hand-read defaults of its template and says where they were read from', () => {
    expect(ids.length).toBeGreaterThan(0);
    expect(Object.fromEntries(ids.map((id) => [id, faultsOf(id)]))).toEqual(
      Object.fromEntries(ids.map((id) => [id, []])),
    );
  });
});
