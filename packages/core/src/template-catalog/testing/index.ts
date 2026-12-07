// The template-catalog module's fakes: a Hugging Face lookup over repos a test lists.
import type { RepoView } from '../domain/files.ts';
import type { RepoLookup } from '../application/ports.ts';

/** The commit a fake repo sits at. */
export const FAKE_COMMIT = 'c'.repeat(40);

/** A repo view at {@link FAKE_COMMIT}, not gated, with the given files. */
export const fakeRepo = (id: string, files: RepoView['files'], gated = false): RepoView => ({
  id,
  sha: FAKE_COMMIT,
  gated,
  files,
});

/** A lookup that answers from `repos` by id and rejects an unknown repo. */
export const fakeRepoLookup =
  (repos: readonly RepoView[]): RepoLookup =>
  (id) => {
    const found = repos.find((one) => one.id === id);
    return found === undefined
      ? Promise.reject(new Error(`no repo ${id}`))
      : Promise.resolve(found);
  };
