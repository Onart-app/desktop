import { needsKeyField } from '../../hub/index.ts';
import { hubModelId } from '../domain/hub-repo.ts';
import { hubRow } from '../domain/hub-row.ts';
import { viewHubRepo } from '../domain/hub-verdict.ts';

import type { MemoryBudget } from '../domain/catalog-row.ts';
import type { HubRepoView } from '../domain/hub-verdict.ts';
import type { HubRepoRaw, KeySet } from '../../hub/index.ts';
import type { FamilyContext } from '../../template-catalog/index.ts';
import type { DiffusionEntry, LocalRead, SourceKeyName } from '@onart/contracts';

/** How many of a repo's files a row counts the cached headers of, and a page reads. */
export const PAGE_FILES = 8;

/** What the verdict of a repo needs of the studio: the families its files are judged against and whether a token is stored. */
export interface JudgeDeps {
  /** The families a file is judged against (`judgeLocal`): the index's entries, the generic graph and the engine's waiting families, read at each call. */
  family: () => FamilyContext;
  /** Whether a source's token is stored: a gated repo is listed with its download locked until it is (`needsKey`). */
  keySet?: KeySet | undefined;
}

/** The token a repo asks and the user has not stored, while its download stands locked for it (a gated repo). */
export const keyOf = (
  repo: Pick<HubRepoRaw, 'id' | 'gated'>,
  keySet: KeySet | undefined,
): SourceKeyName | undefined => {
  const key = needsKeyField(repo, keySet);
  return key.keyLocked ? key.needsKey : undefined;
};

/** The names of the entries by id, for the verdict's labels. */
const labelsOf =
  (family: FamilyContext) =>
  (ids: readonly string[]): Record<string, string> | undefined => {
    const named = ids.flatMap((id) => {
      const label = family.entries.find((entry) => entry.manifest.id === id)?.manifest.label;
      return label === undefined ? [] : [[id, label] as const];
    });
    return named.length === 0 ? undefined : Object.fromEntries(named);
  };

/** A repo judged: how its files read and the row that says it. */
export interface Judged {
  readonly row: DiffusionEntry;
  readonly view: HubRepoView;
}

/**
 * A repo as a row: its files judged by the headers `reads` holds (by the file's sha256), and, for a gated repo with no token stored, locked: its
 * files are never read, its row says which token it asks. `detailed` says `repo` carries its files' sizes and hashes.
 */
export function judgeRepo(
  deps: JudgeDeps,
  input: {
    repo: HubRepoRaw;
    detailed: boolean;
    reads: ReadonlyMap<string, LocalRead>;
    place: number;
    budget: MemoryBudget;
  },
): Judged {
  const { repo, budget } = input;
  const family = deps.family();
  const id = hubModelId(repo.id);
  const needsKey = keyOf(repo, deps.keySet);
  const view = viewHubRepo({
    id,
    repo,
    detailed: input.detailed,
    // a gated repo's files are refused to an anonymous call: whatever header was kept is not read for it
    read: (file) => (needsKey === undefined ? input.reads.get(file.sha256) : undefined),
    family,
    budget,
  });
  return {
    view,
    row: hubRow({
      repo,
      id,
      place: input.place,
      view,
      budget,
      labels: labelsOf(family),
      needsKey: view.state === 'pending' ? needsKey : undefined,
    }),
  };
}
