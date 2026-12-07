import { describe, expect, it } from 'vitest';

import { bulkCatalog } from '../testing/llm-catalog.ts';
import { demoLlmStudio as studioWith } from '../testing/llm-studio.ts';
import { llmRowsDrawn, llmWordOf, openLlm, useLlmHarness } from './llm-harness.ts';
import { stubObserver } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useLlmHarness();

/** The id of the n-th repo of `bulkCatalog`. */
const bulk = (at: number): string => `bulk/model-${String(at).padStart(3, '0')}-GGUF`;

describe('the Hugging Face list in pages', () => {
  it('asks for the next page when the end marker comes into view, and for the last one after it', async () => {
    const studio = studioWith(bulkCatalog(120));
    const watching = stubObserver();
    await openLlm(studio);
    await llmRowsDrawn(50);
    watching.reach();
    await llmRowsDrawn(100);
    expect(studio.hubCalls.at(-1)?.cursor).toBe(50);
    watching.reach();
    await llmRowsDrawn(120);
    expect(studio.hubCalls.at(-1)?.cursor).toBe(100);
  });

  it('refetches only the pages already loaded when the fill reads more', async () => {
    const studio = studioWith(bulkCatalog(120));
    const watching = stubObserver();
    await openLlm(studio);
    await llmRowsDrawn(50);
    watching.reach();
    await llmRowsDrawn(100);
    const before = studio.hubCalls.length;

    studio.emitHub('list');
    await until(() => {
      expect(studio.hubCalls.length).toBe(before + 2);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    // two pages were loaded, so two calls — the first from the start, the second at its cursor — and never the third
    expect(studio.hubCalls.slice(before).map((call) => call.cursor)).toEqual([undefined, 50]);
  });

  it('patches the progress of a download into a row of a later page without a refetch', async () => {
    const studio = studioWith(bulkCatalog(120));
    const watching = stubObserver();
    await openLlm(studio);
    await llmRowsDrawn(50);
    watching.reach();
    await llmRowsDrawn(100);
    const calls = studio.hubCalls.length;
    const repo = bulk(70);
    const file = studio.hub.items.find((one) => one.repo === repo)?.recommended;
    if (file === undefined) {
      throw new Error('seed');
    }
    studio.progress(repo, file.path, Math.floor(file.bytes / 2));
    await until(() => {
      expect(llmWordOf(repo)).toBe('50%');
    });
    expect(studio.hubCalls).toHaveLength(calls);
  });
});
