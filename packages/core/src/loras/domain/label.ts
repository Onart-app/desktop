/** The file's name without its folders and extension: what the panel shows for a hand-dropped file. */
export function fileStem(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('\\'), name.lastIndexOf('/')) + 1);
  const stem = base.replace(/\.[^.]+$/, '');
  return stem === '' ? name : stem;
}

/**
 * What the panel shows for a catalog file. A hand-dropped file is its stem. A file from Hugging Face is
 * its repo's name (`origin.label`), or `<repo name> / <stem>` when the catalog holds two or more files
 * of that repo, so they can be told apart.
 */
export function loraLabel(input: {
  name: string;
  /** The repo's name, when the file has an origin. */
  originLabel?: string | undefined;
  /** How many files of the same repo the catalog holds (this one included). */
  repoFiles: number;
}): string {
  const stem = fileStem(input.name);
  if (input.originLabel === undefined) {
    return stem;
  }
  return input.repoFiles >= 2 ? `${input.originLabel} / ${stem}` : input.originLabel;
}
