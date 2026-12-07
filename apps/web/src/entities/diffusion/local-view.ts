import { w } from '../../shared/i18n/index.ts';

import type { DiffusionLocal } from '@onart/contracts';

/** The family value that runs a whole checkpoint on the generic graph (`models.families`). */
export const GENERIC = 'generic';

/** What the family select's first row stands for: the choice is taken away and the studio reads the file again. */
export const FAMILY_AUTO = '';

/** The name of the generic checkpoint graph, as a family. */
export const genericName = (): string => w().web.entities.diffusion.local.genericGraph;

/** How a family was settled, in the page's words (`familyFrom`). */
const familyWay = (from: DiffusionLocal['familyFrom']): string => {
  const t = w().web.entities.diffusion.local;
  const words: Readonly<Record<DiffusionLocal['familyFrom'], string>> = {
    file: t.fromFile,
    chosen: t.chosen,
    none: t.genericGraph,
  };
  return words[from];
};

/** The name of a family choice: the entry's own, else the generic graph's word. */
const nameOf = (local: DiffusionLocal, id: string): string =>
  id === GENERIC ? genericName() : (local.labels?.[id] ?? id);

/** The facts of a model file of the user's own, as its page lists them. */
export interface LocalFacts {
  /** The file as the engine lists it. */
  file: string;
  folder: string;
  /** The file's own word for what it is (`modelspec.architecture`); absent when it has none. */
  own: string | undefined;
  /** The family's name: its entry's, «типовий граф», or «не обрано» for a file that cannot run until one is. */
  family: string;
  /** How the family is known («прочитано з файлу», «обрано вами», «типовий граф»); absent for a file with none, which says «схоже на …» when it looks like one. */
  how: string | undefined;
  /** Whether the page has a family to say: a part of a model or a layout the engine does not read has none, and no family to choose. */
  hasFamily: boolean;
}

/**
 * What the page says of a model file of his own: the file, its folder, the file's own word, the family and how it is known. `runnable` is
 * whether the row has no reason (`unbuilt`): a file with no family that runs is on the generic graph.
 */
export function localFacts(local: DiffusionLocal, runnable: boolean): LocalFacts {
  const family =
    local.family !== undefined
      ? nameOf(local, local.family)
      : local.familyFrom === 'chosen'
        ? genericName()
        : runnable
          ? genericName()
          : w().web.entities.diffusion.local.notChosen;
  const how =
    local.familyFrom === 'none' && !runnable
      ? local.similar === undefined
        ? undefined
        : w().web.entities.diffusion.local.similarTo(nameOf(local, local.similar))
      : familyWay(local.familyFrom);
  return {
    file: local.file,
    folder: local.folder,
    own: local.architecture,
    family,
    how,
    hasFamily: local.refusal !== 'part' && local.refusal !== 'format',
  };
}

/** One row of the family select. */
export interface FamilyChoice {
  value: string;
  label: string;
}

/**
 * The rows of the select «Родина», or `null` when the page offers none: reading failed (`familyFrom` `none`), only the key names matched
 * (`similar`), the user chose (so the choice can be taken back) or several entries share the file's signature. The entries are
 * `candidates` in the studio's order; a choice already made is first taken back by «Автоматично».
 */
export function familyChoices(local: DiffusionLocal): FamilyChoice[] | null {
  const offered =
    local.familyFrom !== 'file' || local.similar !== undefined || local.candidates.length > 1;
  if (!offered || local.candidates.length === 0) {
    return null;
  }
  return [
    ...(local.familyFrom === 'chosen'
      ? [{ value: FAMILY_AUTO, label: w().web.entities.diffusion.local.auto }]
      : []),
    ...local.candidates.map((id) => ({ value: id, label: nameOf(local, id) })),
  ];
}

/** The select's current value: the user's choice, else none (the select then says the family the studio read). */
export const chosenFamily = (local: DiffusionLocal): string =>
  local.familyFrom === 'chosen' ? (local.family ?? GENERIC) : FAMILY_AUTO;
