import { describe, expect, it } from 'vitest';

import { formatPercent } from '../../shared/lib/index.ts';
import { llmFile, llmModel, llmRepo, QWEN_ID, QWEN_REPO } from '../../testing/llm-catalog.ts';
import { llmStarterProgress, starterRepo, starterToChoose } from './starter.ts';

const curated = (repo: string, order: number, over = {}) =>
  llmRepo(repo, { curated: { order }, ...over });

describe('starterRepo', () => {
  it('is the first curated repo whose recommended quant runs here, with the RAM spilling too', () => {
    const repos = [
      llmRepo('other/Popular-GGUF', { downloads: 9e6 }),
      curated('x/Third-GGUF', 2),
      curated('x/Second-GGUF', 1, { fit: 'partial' }),
      curated('x/First-GGUF', 0, { fit: 'none' }),
    ];
    expect(starterRepo(repos)?.repo).toBe('x/Second-GGUF');
  });

  it('offers nothing while the first repo is unread or there is no GPU reading, and nothing when none fits', () => {
    expect(
      starterRepo([curated('x/First-GGUF', 0, { fit: 'unknown' }), curated('x/B-GGUF', 1)]),
    ).toBeUndefined();
    expect(starterRepo([curated('x/First-GGUF', 0, { fit: 'none' })])).toBeUndefined();
  });
});

describe('starterToChoose', () => {
  const withQuant = curated(QWEN_REPO, 0, { recommended: llmFile(QWEN_ID, { recommended: true }) });
  const origin = { repo: QWEN_REPO, revision: 'a'.repeat(40), url: 'https://example.test/q' };
  const here = llmModel(QWEN_ID, { origin });

  it('chooses the landed quant when no assistant is chosen, the studio-run or the server one', () => {
    expect(starterToChoose(withQuant, [here], { source: 'studio', local: { active: '' } })).toBe(
      QWEN_ID,
    );
    expect(starterToChoose(withQuant, [here], { source: 'external', model: '' })).toBe(QWEN_ID);
  });

  it('chooses nothing when an assistant is chosen or the file is not here yet', () => {
    const own = { source: 'studio', local: { active: 'other.gguf' } };
    expect(starterToChoose(withQuant, [here], own)).toBeNull();
    expect(starterToChoose(withQuant, [here], { source: 'external', model: 'gpt' })).toBeNull();
    expect(starterToChoose(withQuant, [], { source: 'studio' })).toBeNull();
  });
});

describe('llmStarterProgress', () => {
  it('says the repo’s run as the studio gives it, whatever bytes it holds', () => {
    const progress = llmStarterProgress(
      llmRepo('unsloth/y', { download: { received: 300, total: 1000, percent: 42 } }),
    );

    expect(progress?.percent).toBe(formatPercent(42));
    expect(progress?.fraction).toBe(0.42);
  });

  it('says nothing while no file of the repo is in flight', () => {
    expect(llmStarterProgress(llmRepo('unsloth/y'))).toBeNull();
  });
});
