import { AppError, civitaiModelOf, providerOfRepo } from '@onart/contracts';

import { civitaiRepoOf } from '../domain/civitai.ts';

import type { CivitaiClient, HubClient } from './ports.ts';
import type { CivitaiModelRaw } from '../domain/civitai.ts';
import type { HubRepoRaw } from '../../hub/index.ts';

/** How many descriptions the client keeps from the lists it served: a page opened from a list needs no second call for its text. */
const DESCRIPTION_CAP = 64;

/** A call that must not reach a source: Civitai's file is not read before it is downloaded (a header would need the key). */
const notRead = (id: string): AppError =>
  new AppError('INTERNAL', `The header of ${id} is not read before its download`, {
    details: { reason: 'unread', repo: id },
  });

/** The answer of a Civitai model that is no row: gone, archived or with no file the studio can offer. */
const noModel = (id: string): AppError =>
  new AppError('INTERNAL', `Civitai has no LoRA ${id} with a file to offer`, {
    details: { reason: 'http', status: 404, repo: id },
  });

/**
 * The hub client of the «LoRA» catalog with Civitai in it: a repo id `civitai/<model id>` goes to Civitai (its model call and its
 * description as the README), every other call to `hf` as before, and `listCivitai` lists Civitai's LoRAs as hub repos
 * ({@link civitaiRepoOf}). The kit's loader, filler, detail and plan run on it unchanged.
 */
export function withCivitai(hf: HubClient, civitai: CivitaiClient): HubClient {
  const descriptions = new Map<string, string | null>();
  const remember = (model: CivitaiModelRaw, id: string): void => {
    descriptions.delete(id);
    descriptions.set(id, model.description ?? null);
    for (const key of descriptions.keys()) {
      if (descriptions.size <= DESCRIPTION_CAP) {
        break;
      }
      descriptions.delete(key);
    }
  };
  const modelOf = async (id: string, signal?: AbortSignal): Promise<CivitaiModelRaw> => {
    const number = civitaiModelOf(id);
    if (number === undefined) {
      throw noModel(id);
    }
    const model = await civitai.model(number, signal);
    remember(model, id);
    return model;
  };

  return {
    ...hf,
    repo: async (id, signal) => {
      if (providerOfRepo(id) !== 'civitai') {
        return hf.repo(id, signal);
      }
      const repo = civitaiRepoOf(await modelOf(id, signal));
      if (repo === undefined) {
        throw noModel(id);
      }
      return repo;
    },
    readme: async (id, revision, signal) => {
      if (providerOfRepo(id) !== 'civitai') {
        return hf.readme(id, revision, signal);
      }
      const text = descriptions.has(id)
        ? descriptions.get(id)
        : (await modelOf(id, signal)).description;
      return text === undefined || text === null || text.trim() === '' ? null : text;
    },
    header: (id, revision, path, signal) =>
      providerOfRepo(id) === 'civitai'
        ? Promise.reject(notRead(id))
        : hf.header(id, revision, path, signal),
    listCivitai: async (input, signal) => {
      const { models } = await civitai.list(input, signal);
      const repos: HubRepoRaw[] = [];
      for (const model of models) {
        const repo = civitaiRepoOf(model);
        if (repo !== undefined) {
          remember(model, repo.id);
          repos.push(repo);
        }
      }
      return { repos };
    },
  };
}
