import { providerOfRepo } from '@onart/contracts';

import type { HubRepoRaw } from './types.ts';
import type { SourceKeyName } from '@onart/contracts';

// Which of a catalog's rows ask for a key the user has not stored: a key is an option, so the row is listed and, where
// the source is known to refuse the download without one, its download stands locked. Pure.

/** Whether the key or token of a source is stored (the server's settings answer it; a key's text never comes this far). */
export type KeySet = (source: SourceKeyName) => boolean;

/** The Civitai models refused a download made without a key, now: none once a key is stored. */
export type KeyRefused = () => readonly string[];

/**
 * The key fields of a repo's row or page: `needsKey` (the key row) and `keyLocked` (the download lock, present only when true).
 * A Civitai model gets `needsKey: civitai` while no Civitai key is stored (a Civitai download is tried without a key, so the row
 * shows before any refusal) and `keyLocked` only while Civitai refused that model (`refused`) and no key is stored. A Hugging Face
 * repo gets both while it is gated (or private) and no token is stored (the hub always refuses it). With the key stored, neither:
 * the repo is an ordinary row (a refusal by the source's own terms comes with the download).
 */
export const needsKeyField = (
  repo: Pick<HubRepoRaw, 'id' | 'gated'>,
  keySet: KeySet | undefined,
  refused: readonly string[] = [],
): { needsKey?: SourceKeyName; keyLocked?: true } => {
  const source: SourceKeyName = providerOfRepo(repo.id);
  if (keySet?.(source) === true) {
    return {};
  }
  if (source === 'civitai') {
    return refused.includes(repo.id) ? { needsKey: source, keyLocked: true } : { needsKey: source };
  }
  return repo.gated ? { needsKey: source, keyLocked: true } : {};
};

/** The most Civitai models the studio remembers as refused; the oldest is forgotten first. */
const REFUSED_CAP = 256;

/** What the hub remembers of the Civitai models that refused a download made without a key (in memory only). */
export interface KeyRefusals {
  /** Remembers `repo` as refused; nothing while a Civitai key is stored (a refusal then is the key's, `denied`). */
  readonly add: (repo: string) => void;
  /** The refused models now: none, and the set emptied, once a Civitai key is stored. */
  readonly ids: KeyRefused;
}

/**
 * The refused Civitai models of one hub: a bounded set in memory, owned by the hub that made it, emptied the first time it is
 * read after a Civitai key is stored.
 */
export function makeKeyRefusals(keySet: KeySet, cap = REFUSED_CAP): KeyRefusals {
  const refused = new Set<string>();
  return {
    add: (repo) => {
      if (providerOfRepo(repo) !== 'civitai' || keySet('civitai')) {
        return;
      }
      refused.delete(repo);
      refused.add(repo);
      for (const old of refused) {
        if (refused.size <= cap) {
          break;
        }
        refused.delete(old);
      }
    },
    ids: () => {
      if (keySet('civitai')) {
        refused.clear();
      }
      return [...refused];
    },
  };
}

/** What of the keys changes a row (a list keeps its built rows while this stays the same): whether each source's key is stored, and the Civitai models refused for want of one. */
export const keysStamp = (keySet: KeySet | undefined, refused: KeyRefused | undefined) => [
  keySet?.('huggingface') ?? false,
  keySet?.('civitai') ?? false,
  refused?.() ?? [],
];
