import { uk } from '@onart/i18n';

import { w } from '../i18n/index.ts';
import { LICENSE_WORDS } from './catalog-query.ts';

import type { LicenseCommercial } from '@onart/contracts';

/** The start of a Civitai licence code: its name is said in place of the code. */
const CIVITAI_PREFIX = 'civitai-';

/** What a licence allows, in the five classes a diffusion model's manifest already uses (`license.commercial`). */
export type LicenseClass = LicenseCommercial;

/** The licence of a model as every catalog says it: the word, its tooltip and, when the repo gives one, the page to read it on. */
export interface LicenseFact {
  /** The licence's name as the repo or the manifest gives it («apache-2.0», «FLUX.1 Non-Commercial»): the page's closing line. */
  name: string;
  /** «Комерційна», «Некомерційна»: what the licence allows. */
  word: string;
  /** What the licence allows, in a short line with no code: «Дозволяє комерційне використання». */
  meaning: string;
  /** The meaning and the licence's own code, or its name for a Civitai code: «Дозволяє комерційне використання (apache-2.0)». */
  hint: string;
  /** The licence's page (the repo's own link), or null when none is given. */
  href: string | null;
}

/** The licence fact of a model whose class is known; `href` is the licence's page, when there is one. */
export function licenseFact(
  code: string | undefined,
  klass: LicenseClass,
  href?: string,
): LicenseFact {
  const { meaning: meanings, codeNames, unread } = w().web.shared.lib.license;
  // a manifest built before the studio left the word out holds the Ukrainian «unread» as the licence's name
  const named = code === undefined || code === uk.web.shared.lib.license.unread ? undefined : code;
  const name =
    named === undefined
      ? unread
      : Object.hasOwn(codeNames, named)
        ? (codeNames[named] ?? named)
        : named;
  const meaning = meanings[klass];
  // Civitai's name stands in place of its code; any other named code (Hugging Face's «other») keeps the code beside its name
  const codeKept = named !== undefined && name !== named && !named.startsWith(CIVITAI_PREFIX);
  return {
    name,
    word: LICENSE_WORDS[klass] ?? name,
    meaning,
    hint: `${meaning} (${codeKept ? `${name}, ${named}` : name})`,
    href: href ?? null,
  };
}

/** The licence as a catalog row's fact of column `slot`: its icon, the word and the tooltip «Ліцензія: …»; none when the repo names no licence. */
export function licenseCells(
  fact: LicenseFact | null,
  slot: number,
): { icon: 'license'; text: string; hint: string; slot: number }[] {
  return fact === null
    ? []
    : [
        {
          icon: 'license',
          text: fact.word,
          hint: w().web.shared.lib.license.hint(fact.hint),
          slot,
        },
      ];
}

/**
 * The licence fact of a Hugging Face repo from its code, the class the studio judged for it (`licenseClass`; it comes with the code, and a repo
 * answered without one reads as `unknown`) and its link; null when the repo names no licence.
 */
export function licenseOf(
  code: string | undefined,
  klass: LicenseClass | undefined,
  href?: string,
): LicenseFact | null {
  return code === undefined ? null : licenseFact(code, klass ?? 'unknown', href);
}
