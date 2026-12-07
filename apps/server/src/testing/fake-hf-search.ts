import type { FakeRepo } from './fake-hf.ts';

/** The filters of an image-model list call: the pipeline tag and the model tree's relations to a base (`base_model:finetune:<repo>`, `base_model:quantized:<repo>`). */
const isImageFilter = (filter: string): boolean =>
  filter === 'text-to-image' ||
  filter.startsWith('base_model:finetune:') ||
  filter.startsWith('base_model:quantized:');

/**
 * The ids an image-model list call names: the repos carrying every one of its image filters (`text-to-image` is the pipeline tag too) and holding the
 * `search` text, most downloaded first; `undefined` when the call has no image filter (it is another catalog's).
 */
export function imageIds(
  repos: Iterable<FakeRepo>,
  filters: readonly string[],
  search: string | null,
): string[] | undefined {
  const tags = filters.filter(isImageFilter);
  if (tags.length === 0) {
    return undefined;
  }
  const text = search?.toLowerCase();
  return [...repos]
    .filter((repo) =>
      tags.every(
        (tag) =>
          repo.tags?.includes(tag) === true ||
          (tag === 'text-to-image' && repo.pipelineTag === tag),
      ),
    )
    .filter((repo) => text === undefined || repo.id.toLowerCase().includes(text))
    .toSorted((a, b) => (b.downloads ?? 1) - (a.downloads ?? 1))
    .map((repo) => repo.id);
}

/** The ids that hold the squashed `search` text (case and punctuation ignored): how the fake reads a LoRA search over repo ids. */
export const idsHolding = (ids: Iterable<string>, search: string): string[] =>
  [...ids].filter((id) =>
    id
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .includes(search),
  );
