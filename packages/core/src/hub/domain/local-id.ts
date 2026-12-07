// The key of a row for a file of the user's own that no repo names: every catalog's `local` rows are keyed one way. Pure.

/** The owner of a local row's `repo` id and its `author` (a real Hugging Face owner never reaches the list by this path). */
export const LOCAL_OWNER = 'local';

/** The longest part of a repo id (`HfRepoIdSchema`). */
const PART_MAX = 96;

/**
 * The key of a local row: `local/<name>` with every character outside `[\w.-]` written as `_` and the name cut to fit. Two names
 * that read the same so (`my style` and `my_style`, or two long paths alike in their first 96 characters) are told apart by `-2`, `-3`… in the
 * order of the catalog, so no two rows share a key (`taken` holds the keys given so far, lower case).
 */
export function localRepoId(name: string, taken: Set<string>): string {
  const written = name.replaceAll(/[^\w.-]/g, '_');
  const base = written === '.' || written === '..' ? '_' : written;
  let id = `${LOCAL_OWNER}/${base.slice(0, PART_MAX)}`;
  for (let n = 2; taken.has(id.toLowerCase()); n += 1) {
    const suffix = `-${String(n)}`;
    id = `${LOCAL_OWNER}/${base.slice(0, PART_MAX - suffix.length)}${suffix}`;
  }
  taken.add(id.toLowerCase());
  return id;
}
