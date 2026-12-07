import { civitaiModelOf } from '@onart/contracts';

import type { HubRepoRaw } from './types.ts';

/** Whether the repo's tags mark it adult: the community tags `nsfw` and `not-for-all-audiences`. */
export function isNsfw(tags: readonly string[]): boolean {
  return tags.some((tag) => {
    const lower = tag.toLowerCase();
    return lower === 'nsfw' || lower === 'not-for-all-audiences';
  });
}

/** The repo's name: the part of `<owner>/<repo>` after the slash. */
export function repoName(repo: string): string {
  return repo.slice(repo.indexOf('/') + 1);
}

/** The name a repo is shown by: its own `title` (a Civitai model's name, which its id `civitai/<number>` does not carry), else {@link repoName}. */
export const repoTitle = (repo: Pick<HubRepoRaw, 'id' | 'title'>): string =>
  repo.title ?? repoName(repo.id);

/** The repo's page on its provider's site: Hugging Face, or Civitai for a `civitai/<model id>` repo. */
export const repoUrl = (repo: string): string => {
  const model = civitaiModelOf(repo);
  return model === undefined
    ? `https://huggingface.co/${repo}`
    : `https://civitai.com/models/${String(model)}`;
};

/** An ISO timestamp as contracts write it (`toISOString`), or `undefined` for text that is not a date. */
export function timestampOf(text: string | undefined): string | undefined {
  if (text === undefined) {
    return undefined;
  }
  const time = Date.parse(text);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

/** The repo's license page when the card gives a web address (a relative `LICENSE` file name is no link). */
export const licenseLinkOf = (link: string | undefined): { licenseLink?: string } =>
  link !== undefined && /^https?:\/\//.test(link) ? { licenseLink: link } : {};

/** A widget prompt that says something: not empty and not the placeholder `-`. */
export function realPrompt(text: string | undefined): string | undefined {
  const trimmed = text?.trim();
  return trimmed === undefined || trimmed === '' || trimmed === '-' ? undefined : trimmed;
}

/** The prompts of a repo's widget examples that say something. */
export function widgetPrompts(repo: Pick<HubRepoRaw, 'widget'>): string[] {
  return repo.widget.flatMap((item) => {
    const prompt = realPrompt(item.prompt);
    return prompt === undefined ? [] : [prompt];
  });
}
