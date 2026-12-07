import { formatPercent, formatProgress } from '../../shared/lib/index.ts';
import { modelsOf } from './installed-view.ts';

import type { StarterProgress } from '../../shared/ui/index.ts';
import type { LlmHubRepo, LlmInstalled } from '@onart/contracts';

/** How far the repo's download is (every file of it in flight, the quant and its projector together) for the line under the starter row; null while none is. */
export function llmStarterProgress(repo: LlmHubRepo): StarterProgress | null {
  const { download } = repo;
  return download === undefined
    ? null
    : {
        part: null,
        amount: formatProgress(download.received, download.total),
        percent: formatPercent(download.percent),
        fraction: download.total === 0 ? 0 : Math.min(1, download.received / download.total),
      };
}

/** Whether a model with this fit runs on this PC (on the card, or with the RAM's help). */
const runs = (fit: LlmHubRepo['fit']): boolean => fit === 'full' || fit === 'partial';

/**
 * The assistant the first run offers: the first repo of the studio's shortlist (`curated`, in its order) whose recommended quant runs on this PC. A repo the studio has
 * not read yet (its fit still `unknown`) holds the place, so a later repo does not show for a moment and give way; nothing is offered while it waits, and with no GPU reading.
 */
export function starterRepo(repos: readonly LlmHubRepo[]): LlmHubRepo | undefined {
  const shortlist = repos
    .filter((repo) => repo.curated !== undefined)
    .toSorted((a, b) => (a.curated?.order ?? 0) - (b.curated?.order ?? 0));
  for (const repo of shortlist) {
    if (repo.recommended !== undefined && runs(repo.fit)) {
      return repo;
    }
    if (repo.fit === 'unknown') {
      return undefined;
    }
  }
  return undefined;
}

/** The assistant settings the choice reads: which kind answers, the studio's own model that is chosen and the server's. */
interface LlmChoice {
  source?: string | undefined;
  model?: string | undefined;
  local?: { active?: string | undefined } | undefined;
}

/** Whether an assistant is chosen: the studio's own model picked (`local.active`), or a model of the other server named. */
const chosen = (llm: LlmChoice): boolean =>
  (llm.source === 'studio' ? (llm.local?.active ?? '') : (llm.model ?? '')) !== '';

/**
 * The installed id the starter assistant takes as the chosen one once its download has landed: none is chosen yet, and the repo's recommended quant is here. Null when nothing is to be
 * chosen (an assistant is chosen already, or the file is not here yet). A choice only: it loads nothing.
 */
export function starterToChoose(
  repo: LlmHubRepo,
  installed: readonly LlmInstalled[],
  llm: LlmChoice,
): string | null {
  const path = repo.recommended?.path;
  if (chosen(llm) || path === undefined) {
    return null;
  }
  const here = modelsOf(installed, repo.repo, repo.here).find(
    (model) => model.broken !== true && model.id.endsWith(path),
  );
  return here?.id ?? null;
}
