import { isGeneratedFrame, modeEditedFromBase, refineProfileOf } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { isMaskedFrame } from './mask.ts';

import type { IconName } from '../../shared/ui/index.ts';
import type {
  CROP_MODE,
  Frame,
  GeneratedFrame,
  ModelInfo,
  PostProcessKind,
} from '@onart/contracts';

const words = () => w().web.entities.frame.version;

/** What made a version of a card: the history's tooltips say it. */
export type VersionKind =
  | 'generation'
  | 'edit'
  | 'detail'
  | 'upscale'
  | 'cutout'
  | 'restore'
  | 'whiten'
  | 'crop'
  | 'import';

/**
 * The words the card's history says, the one table: what made a version, which one is main, what a press does, and what
 * a deleted version is. The viewer's «База» circle and the toasts of a version read the same rows, never a second spelling.
 */
export const VERSION_WORDS = {
  kind: {
    get generation() {
      return w().common.generation;
    },
    get edit() {
      return w().common.edit;
    },
    get detail() {
      return w().common.detail;
    },
    upscale: '2048',
    get cutout() {
      return w().common.noBackground;
    },
    get restore() {
      return w().common.restorer;
    },
    get whiten() {
      return words().whiteBackground;
    },
    get crop() {
      return w().common.cropped;
    },
    get import() {
      return w().common.downloaded;
    },
  } satisfies Record<VersionKind, string>,
  /** The tooltip's last line on the main version. */
  get main() {
    return words().main;
  },
  /** The tooltip's last line on a live version, and the base circle's last line when a press makes it main. */
  get makeMain() {
    return words().makeMain;
  },
  /** The tooltip of a version that is in the trash, and of one deleted for good (a stub). */
  get trashed() {
    return words().trashed;
  },
  get purged() {
    return words().purged;
  },
  /** The tooltip of the row's end, where a version is being made. */
  get working() {
    return words().working;
  },
  /** The tooltip of a seed of the card's request that waits its turn. */
  get queued() {
    return words().queued;
  },
  /** The tooltip's line on a version that is not on screen: it can be compared with the one that is. */
  get compare() {
    return words().compare;
  },
  /** The work cell's line: a version being made cannot be compared yet. */
  get compareWorking() {
    return words().compareWorking;
  },
  /** The stub’s touch menu row: a version in the trash goes back into its card. */
  get restore() {
    return w().common.restore;
  },
  /** The ✕'s tooltip and the touch menu's row. */
  get remove() {
    return words().remove;
  },
  /** The toast of a version put in the trash alone, and of one the anonymous session deletes. */
  get removed() {
    return words().removed;
  },
  get discarded() {
    return words().discarded;
  },
  /** The history's row of a version made main. */
  get madeMain() {
    return words().madeMain;
  },
  /** A failed press on a version. */
  get makeFailed() {
    return words().makeFailed;
  },
  /** The version menu's row that makes the version an image of its own, its tooltip, its toast and its failure. */
  get detach() {
    return words().detach;
  },
  get detachHint() {
    return words().detachHint;
  },
  get detached() {
    return words().detached;
  },
  get detachFailed() {
    return words().detachFailed;
  },
  /** The block's name for a screen reader. */
  get history() {
    return words().history;
  },
} as const;

/**
 * The icon of each kind of version: the frame menu's icon of the act that makes it, so one act has one form wherever its version is
 * named (the gallery card's steps, the history's circles).
 */
export const VERSION_ICONS = {
  generation: 'generate',
  edit: 'edit',
  detail: 'detail',
  upscale: 'upscale',
  cutout: 'cutout',
  restore: 'clean',
  whiten: 'whiten',
  crop: 'crop',
  import: 'imported',
} as const satisfies Record<VersionKind, IconName>;

/** The procedures' modes (`mode` of a frame a procedure made) and the kind of version each is. */
export const PROCEDURE_KINDS = {
  'upscale-2048': 'upscale',
  upscale: 'upscale',
  cutout: 'cutout',
  restore: 'restore',
  whiten: 'whiten',
  crop: 'crop',
} as const satisfies Record<PostProcessKind | typeof CROP_MODE, VersionKind>;

/**
 * Whether a generated `frame` is a detail version: a child at the profile its model refines at («Деталізувати»), or one made from an init
 * image and a mask in a mode that takes no mask, which took the mask for its detail areas alone (an area edit's mode takes one).
 */
function isDetailVersion(frame: GeneratedFrame, model: ModelInfo | undefined): boolean {
  const ofAreas =
    frame.init !== undefined && frame.mask !== undefined && !isMaskedFrame(frame, model?.modes);
  return ofAreas || (frame.parentId !== null && frame.profile === refineProfileOf(model));
}

/**
 * What made `frame`: a procedure by its mode (2048, cutout), a picture the user brought, «Деталізувати» (a child at the profile its
 * model refines at) or its areas, an edit (a mode that edits from a base, or any that took an init image and a mask), else a plain generation.
 * `models` is what `models.list` answers; with no word on the frame's model the conventional names stand.
 */
export function versionKind(frame: Frame, models: readonly ModelInfo[] = []): VersionKind {
  const procedure = (PROCEDURE_KINDS as Readonly<Record<string, VersionKind>>)[frame.mode];
  if (procedure !== undefined) {
    return procedure;
  }
  if (!isGeneratedFrame(frame)) {
    return 'import';
  }
  const model = models.find((one) => one.id === frame.model);
  if (isDetailVersion(frame, model)) {
    return 'detail';
  }
  return modeEditedFromBase(frame.mode, model?.modes) || isMaskedFrame(frame, model?.modes)
    ? 'edit'
    : 'generation';
}

/**
 * The word of what made `frame` («Правка», «2048»). An upscale says the long side it ended at: «2048», «4096», or what he typed (×2 and
 * ×4 of a frame end at different sides, so one fixed word would be wrong).
 */
export function versionKindWord(frame: Frame, models?: readonly ModelInfo[]): string {
  const kind = versionKind(frame, models);
  return frame.mode === 'upscale'
    ? String(Math.max(frame.width, frame.height))
    : VERSION_WORDS.kind[kind];
}
