import { imageCandidates } from '../domain/files.ts';
import { imagePath } from './thumb-index.ts';

import type { ThumbIndex } from './thumb-index.ts';
import type { HubRepoRaw } from '../domain/types.ts';
import type { HubImage } from '@onart/contracts';

/**
 * The pictures of a repo's card, each registered with the thumbnail index and pinned to `revision` (the hub kit's
 * {@link imageCandidates} rules): what «LoRA»'s and «Дифузія»'s cards show.
 */
export function cardImages(source: {
  id: string;
  repo: Pick<HubRepoRaw, 'widget' | 'siblings'>;
  revision: string;
  thumbs: ThumbIndex;
}): HubImage[] {
  const { repo } = source;
  return imageCandidates({
    widget: repo.widget,
    siblings: repo.siblings,
    repo: source.id,
    revision: source.revision,
  }).map((candidate) => ({
    thumb: imagePath(source.thumbs.register(candidate.url)),
    original: candidate.url,
    ...(candidate.prompt === undefined ? {} : { prompt: candidate.prompt }),
  }));
}
