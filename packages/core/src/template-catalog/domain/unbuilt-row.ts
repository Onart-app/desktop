import type { DiffusionCause, FileSignature, TemplateEntry } from '@onart/contracts';

/** A template of the index that is not a model yet: its model id, name and title, and why, in plain words. */
export interface UnbuiltRow {
  /** The id a row of the catalog carries for it (the template's name, lower-cased with dashes). */
  readonly id: string;
  readonly template: string;
  readonly title: string;
  readonly reason: string;
  /** The reason as a code; absent on a row stored before codes, until the next refresh. */
  readonly cause?: DiffusionCause;
  readonly date?: string;
  /** Set when the engine is what cannot run the template: the signature of its main file, so a file of his of that family says the engine must be updated. */
  readonly signature?: FileSignature;
}

/**
 * The unbuilt rows less those of a template a served entry carries: a row stored before that template built (or before its id was
 * pinned) would else show the model twice, under another id, until the next refresh.
 */
export const unbuiltBeside = (
  unbuilt: readonly UnbuiltRow[],
  entries: Iterable<TemplateEntry>,
): readonly UnbuiltRow[] => {
  const built = new Set(
    [...entries].flatMap((entry) => entry.manifest.catalog?.template?.name ?? []),
  );
  return unbuilt.filter((row) => !built.has(row.template));
};
