import { describe, expect, it } from 'vitest';

import { makeLlmHubWorld } from '../../testing/index.ts';
import { ownGguf } from '../testing/index.ts';

const GB = 1_000_000_000;
const QWEN = 'unsloth/Qwen3.5-4B-GGUF';

/** A repo with two quants; `via` is the list that holds it. */
const qwen = (world: ReturnType<typeof makeLlmHubWorld>, id = QWEN, listed = {}, via?: string) =>
  world.seed({
    id,
    files: [
      { path: 'M-Q6_K.gguf', bytes: 3.5 * GB },
      { path: 'M-Q4_K_M.gguf', bytes: 2.8 * GB },
    ],
    listed,
    ...(via === undefined ? {} : { via }),
  });

describe('the files of his own in the list', () => {
  it('stand after every repo whatever the sort, and the total and the source count are what the pages list', async () => {
    const world = makeLlmHubWorld({ models: [ownGguf('zeta.gguf'), ownGguf('alpha.gguf')] });
    for (let at = 1; at <= 4; at += 1) {
      qwen(world, `bartowski/m${String(at)}-GGUF`, { downloads: at * 10 });
    }
    const pages = [];
    let cursor: number | undefined;
    do {
      const page = await world.list({
        sort: 'popular',
        limit: 3,
        ...(cursor === undefined ? {} : { cursor }),
      });
      pages.push(page);
      cursor = page.next ?? undefined;
    } while (cursor !== undefined);
    const listed = pages.flatMap((page) => page.items.map((one) => one.repo));
    expect(listed).toEqual([
      'bartowski/m4-GGUF',
      'bartowski/m3-GGUF',
      'bartowski/m2-GGUF',
      'bartowski/m1-GGUF',
      'local/alpha.gguf',
      'local/zeta.gguf',
    ]);
    expect(pages.at(-1)?.total).toBe(listed.length);
    const [provider] = await world.facets({ field: 'provider', all: true });
    expect(provider?.values).toEqual([
      { value: 'huggingface', count: 4 },
      { value: 'local', count: 2 },
    ]);
  });

  it('list a file once: the one a repo claims as its quant is the repo’s, never a row of its own', async () => {
    const world = makeLlmHubWorld({
      autoFill: true,
      models: [ownGguf('Other-Q6_K.gguf'), ownGguf('mine.gguf')],
    });
    qwen(world);
    const q6 = world.file(QWEN, 'M-Q6_K.gguf');
    world.installed.files = [{ id: 'Other-Q6_K.gguf', bytes: q6.bytes, sha256: q6.sha256 }];
    await world.list({});
    await world.filler.settled();
    const rows = (await world.list({})).items;
    expect(rows.map((one) => one.repo)).toEqual([QWEN, 'local/mine.gguf']);
    expect(rows[0]?.here).toEqual(['Other-Q6_K.gguf']);
  });

  it('take the typed text, the source, «Лише встановлені» and the memory filter like any row, and a wide search lists none', async () => {
    const world = makeLlmHubWorld({
      models: [ownGguf('mine.gguf'), ownGguf('huge.gguf', { fit: 'none' })],
    });
    qwen(world);
    qwen(world, 'a/wide-GGUF', {}, 'search:wide');
    const reposOf = async (input: Parameters<typeof world.list>[0]) =>
      (await world.list(input)).items.map((one) => one.repo);
    expect(await reposOf({ narrow: 'mine' })).toEqual(['local/mine.gguf']);
    expect(await reposOf({ filters: { provider: ['local'] } })).toEqual(['local/mine.gguf']);
    expect(await reposOf({ filters: { provider: ['local'], memory: 'all' } })).toEqual([
      'local/huge.gguf',
      'local/mine.gguf',
    ]);
    expect(await reposOf({ installed: true })).toEqual(['local/mine.gguf']);
    expect(await reposOf({ search: 'wide' })).toEqual(['a/wide-GGUF']);
  });
});
