import { findInCatalog, noModelWord, PICK_KINDS } from '../../entities/helpers/index.ts';
import { w } from '../../shared/i18n/index.ts';

import type { WhiteFact } from '../../entities/frame/index.ts';
import type { PickKind } from '../../entities/helpers/index.ts';
import type { MenuItem } from '../../shared/ui/index.ts';
import type { FrameActionId } from './frame-action-id.ts';

/**
 * Why a frame act that applies cannot act now: the short reason a menu row carries as its meta, the whole line for its tooltip and the
 * sheet's second line, and, when there is a way out, the helper catalog at a kind (`catalog`: the row's trailing button).
 */
export interface ActRefusal {
  readonly meta: string;
  readonly line: string;
  readonly catalog?: PickKind;
}

/** The refusals that stand now, by action. */
export type ActRefusals = Readonly<Partial<Record<FrameActionId, ActRefusal>>>;

/** Which helper kinds are installed (true), have none (false) or are not known yet (absent: the act is left on and the studio decides). */
export type HelperReady = Readonly<Partial<Record<PickKind, boolean | undefined>>>;

/** The prefix of the value a row's catalog button reports (`catalogKindOf` reads it back). */
const CATALOG_PREFIX = '__catalog:';

/** The kind of helper catalog a row's trailing button named (`refusedItem`), or null for any other value of a menu. */
export function catalogKindOf(value: string): PickKind | null {
  const kind = value.startsWith(CATALOG_PREFIX) ? value.slice(CATALOG_PREFIX.length) : null;
  return PICK_KINDS.find((one) => one === kind) ?? null;
}

/** The acts that run a helper model, and the kind each runs. */
const HELPER_ACTS: Readonly<Partial<Record<FrameActionId, PickKind>>> = {
  upscale: 'upscaler',
  'upscale-to': 'upscaler',
  cutout: 'cutout',
  clean: 'restorer',
};

/** The helper's name as the act reads it in its line. */
const noModelFor = (): Readonly<Record<PickKind, string>> => ({
  upscaler: w().web.features.frameActions.noUpscaleModel(findInCatalog()),
  cutout: w().web.features.frameActions.noCutoutModel(findInCatalog()),
  restorer: w().web.features.frameActions.noRestorerModel(findInCatalog()),
});

/**
 * The words of a whiten that would change nothing, by the studio's `details.ground` of its refusal (`nothing-to-whiten`): the row's meta, its whole line, and the
 * short sentence a toast says. One table for the menu, the viewer and the toast.
 */
export const whitenWords = (): Record<WhitenGround, { meta: string; line: string }> => {
  const words = w().web.features.frameActions;
  return {
    'white-already': { meta: words.whiteAlreadyMeta, line: words.whiteAlreadyLine },
    'not-white': { meta: words.notWhiteMeta, line: words.notWhiteLine },
  };
};

/** The studio's reason a whiten would change nothing. */
type WhitenGround = 'white-already' | 'not-white';

/** The refusal a frame's white fact stands for: the child of a whiten has a white ground already, a frame with another ground has nothing to whiten; none while unknown or white. */
const whitenGroundOf = (fact: WhiteFact | undefined): WhitenGround | null =>
  fact === 'whitened' ? 'white-already' : fact === 'other' ? 'not-white' : null;

/**
 * The refusals of the acts that stand now: the helper acts with no model of their kind installed, and «Вибілити фон» when no frame of
 * `whites` (the facts of the frames the act is on) can be whitened (over a selection it works while one can), and «Той самий кадр на іншій моделі»
 * when no installed model but the frame's own stands (`otherModel` false), and «Ділянки…» of «Деталізувати» when the frame's model takes no
 * start image to redraw (`detailAreas` false). Nothing is refused while a fact is not known: the studio decides then, and a refusal makes
 * the fact known.
 */
export function actRefusals(
  helpers: HelperReady,
  whites: readonly (WhiteFact | undefined)[],
  otherModel?: boolean,
  detailAreas?: boolean,
): ActRefusals {
  const refusals: Partial<Record<FrameActionId, ActRefusal>> = {};
  if (detailAreas === false) {
    const word = w().common.noDetailMode;
    refusals['detail-areas'] = { meta: word, line: word };
  }
  if (otherModel === false) {
    const words = w().web.features.frameActions;
    refusals['other-model'] = { meta: words.noOtherModelMeta, line: words.noOtherModelLine };
  }
  for (const [action, kind] of Object.entries(HELPER_ACTS) as [FrameActionId, PickKind][]) {
    if (helpers[kind] === false) {
      refusals[action] = { meta: noModelWord(), line: noModelFor()[kind], catalog: kind };
    }
  }
  const grounds = whites.map(whitenGroundOf);
  if (grounds.length > 0 && grounds.every((ground) => ground !== null)) {
    refusals.whiten =
      whitenWords()[
        grounds.every((ground) => ground === 'white-already') ? 'white-already' : 'not-white'
      ];
  }
  return refusals;
}

/** Splits `ids` for «Вибілити фон»: `fit` are the frames it can work on, `skipped` how many have nothing to whiten. */
export function splitWhitenable<T extends string>(
  ids: readonly T[],
  whiteOf: (id: T) => WhiteFact | undefined,
): { fit: T[]; skipped: number } {
  const fit = ids.filter((id) => whitenGroundOf(whiteOf(id)) === null);
  return { fit, skipped: ids.length - fit.length };
}

/**
 * The one form of a disabled act's row in a menu: disabled, the short reason as its meta, the whole line as its tooltip and the
 * sheet's second line, and the way out, when there is one, as its trailing button, which a disabled row keeps.
 */
export function refusedItem(
  refusal: ActRefusal,
): Pick<MenuItem, 'disabled' | 'meta' | 'hint' | 'words' | 'trail'> {
  return {
    disabled: true,
    meta: refusal.meta,
    hint: refusal.line,
    words: refusal.line,
    ...(refusal.catalog === undefined
      ? {}
      : {
          trail: {
            icon: 'search',
            value: `${CATALOG_PREFIX}${refusal.catalog}`,
            label: findInCatalog(),
            quiet: true,
          },
        }),
  };
}
