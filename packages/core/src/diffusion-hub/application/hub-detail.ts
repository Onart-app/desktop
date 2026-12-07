import { AppError } from '@onart/contracts';

import { hubModelId } from '../domain/hub-repo.ts';
import { memoryBudget, readingOf } from './rows.ts';

import type { DiffusionRowsDeps } from './rows.ts';
import type { ThumbIndex } from '../../hub/index.ts';
import type { DiffusionDetail } from '@onart/contracts';

/**
 * Builds the page of a Hugging Face repo for `models.detail`: its row, the files with how the studio reads each, the README and pictures of its
 * commit and the licence of its family. A repo has no parameters of its own until a file is installed. `id` must be the id the repo makes
 * (`hubModelId`): a client cannot open a repo under another model's id.
 * @throws {AppError} `NOT_FOUND` for an id that is not the repo's or a studio with no Hugging Face door.
 */
export function makeHubDetail(
  deps: Pick<DiffusionRowsDeps, 'hub' | 'budgetMb' | 'memory'> & { thumbs: ThumbIndex },
): (id: string, repo: string) => Promise<DiffusionDetail> {
  return async (id, repo) => {
    if (deps.hub === undefined || hubModelId(repo) !== id) {
      throw new AppError('NOT_FOUND', `${id} is not in the catalog`, { details: { id } });
    }
    const budget = await memoryBudget(deps);
    const page = await deps.hub.page({ repo, budget, thumbs: deps.thumbs });
    return {
      ...page.row,
      description: page.row.unbuilt ?? page.row.label,
      readme: page.readme,
      document: page.doc,
      images: page.images,
      fetch: page.fetch,
      hubFiles: [...page.files],
      ...(page.familyLicense === undefined ? {} : { familyLicense: page.familyLicense }),
      ...readingOf(budget),
      recommended: {},
      overrides: {},
      effective: {},
    };
  };
}
