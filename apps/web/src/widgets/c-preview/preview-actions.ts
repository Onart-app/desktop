import { VERSION_WORDS } from '../../entities/frame/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { dropSides } from '../../features/compose/index.ts';
import {
  DETAIL_WORDS,
  frameActionWords,
  HOLD_WORDS,
  isHeld,
  requestlessAction,
  trashViewAction,
} from '../../features/frame-actions/index.ts';

import type {
  ActRefusal,
  ActRefusals,
  FrameActionId,
  FrameHold,
} from '../../features/frame-actions/index.ts';
import type { DropSide } from '../../features/compose/index.ts';
import type { IconName, MenuEntry } from '../../shared/ui/index.ts';
import type { Keycaps } from '../../shared/lib/index.ts';

/** What the action row of the viewer needs to know about the open frame and the device (`actionRow`). */
export interface ActionState {
  /** The open frame is in the trash: the same row, with what a trashed frame cannot do refused. */
  trash: boolean;
  /** This device may delete frames for good. */
  canPurge: boolean;
  /** The frame carries a request (not imported, not made by a procedure): its prompt, its parameters and a rerun exist. */
  hasRequest: boolean;
  /** The frame's long side is below 2048. */
  canUpscale: boolean;
  /** «Деталізувати» can work on the frame: its model can detail it, or, for a picture from outside, the parameters panel's model can. */
  canRefine: boolean;
  /** The area mode is on: every action rests (refused with `WHILE_AREA`), none is hidden. */
  area: boolean;
  /** The stage shows a version that is still being drawn: every frame act rests, refused with «Кадр ще створюється». Default false. */
  making?: boolean | undefined;
  /** This device is the PC: «Показати в теці». */
  canReveal: boolean;
  /** The anonymous session: «Зберегти в колекцію…» (`move`) stands where «Показати в теці» does. */
  anonymous: boolean;
  /** What holds the frame now (`useFrameHold`): the acts it blocks are refused with its words. Default none. */
  held?: FrameHold | null | undefined;
  /** Why «У референси» is refused now (`refsRefusalWords`); null or absent: it works. */
  refReason?: string | null | undefined;
  /** Why «Деталізувати» cannot work, when `canRefine` is false (`DETAIL_WORDS`); default: the model cannot. */
  detailReason?: string | null | undefined;
  /** The panel's model edits from a base (`editsWithBase`): «У референси» offers the two places of the panel's drop (`ActionSpec.places`). Default false. */
  editsBase?: boolean | undefined;
  /** This page can put text on the clipboard (`canCopyText`); false refuses «Копіювати параметри». Default true. */
  canCopy?: boolean | undefined;
  /** The acts that apply to the open frame but cannot act now (no model of their kind, nothing to whiten): refused with their line. Default none. */
  refusals?: ActRefusals | undefined;
}

/** What decides whether an action can work now: the facts of `ActionState` every act reads, the rest optional (`refPlaces` is asked by the phone's bar, which holds only these). */
export type ReasonFacts = Pick<ActionState, 'trash' | 'hasRequest' | 'area'> & Partial<ActionState>;

/** The actions of the row: the frame menu's ids (`move` reads «Зберегти в колекцію…»), plus «Копіювати параметри». */
export type ActionId = FrameActionId | 'copy-params';

/** One row of the menu «У референси» opens while the panel's model edits from a base: a place of the panel's drop, acting as its direct key does. */
export interface RefPlace {
  /** `base` acts as «Правити» (E), `ref` as «У референси» (R). */
  key: DropSide['key'];
  icon: IconName;
  label: string;
  kbd?: Keycaps;
  /** Why the place cannot take the frame now, or `null` when it can. */
  reason: string | null;
}

/** One icon of the row: always drawn; `reason` is set while it cannot work (the icon is disabled, the reason in its tooltip). */
export interface ActionSpec {
  id: ActionId;
  icon: IconName;
  label: string;
  kbd?: Keycaps;
  /** Why the action cannot work now, or `null` when it can. For «У референси» with `places`: set only when neither place can act (the reference's reason). */
  reason: string | null;
  /** «У референси» of a model that edits from a base: the two places the press offers instead of acting at once. */
  places?: readonly [RefPlace, RefPlace];
  danger?: boolean;
  /** Stands in the «⋯» menu at the row's end, not as a button of its own. */
  more?: boolean;
  /** The act's refusal (`actRefusals`), when it is why `reason` is set: the «⋯» menu draws the row in the one form of a disabled act. */
  refusal?: ActRefusal;
}

const noRequest = (): string => w().web.widgets.cPreview.refusal.notGenerated;

/** The words of an action: the frame menu's, and the one icon the menu has no row for. */
function words(id: ActionId): Pick<ActionSpec, 'icon' | 'label' | 'kbd' | 'danger'> {
  return id === 'copy-params'
    ? { icon: 'copy', label: w().web.widgets.cPreview.copyParams }
    : frameActionWords(id);
}

/** Whether the action reads the frame's request (the menu's rule for an imported picture, plus the parameters copy). */
const needsRequest = (id: ActionId): boolean =>
  id === 'copy-params' || requestlessAction(id) === null;

/** Whether the action works on a trashed frame (the menu's rule; the parameters copy does). */
const worksInTrash = (id: ActionId): boolean =>
  id === 'copy-params' || trashViewAction(id) !== null;

/** The refusal of the act `id` stands for, if it has one (the parameters copy is no frame act). */
const refusalOf = (id: ActionId, state: ReasonFacts): ActRefusal | undefined =>
  id === 'copy-params' ? undefined : state.refusals?.[id];

/** The refusals that belong to one action alone, by its id. */
const OWN_REASONS: Partial<Record<ActionId, (state: ReasonFacts) => string | null>> = {
  ref: (state) => state.refReason ?? null,
  detail: (state) => (state.canRefine ? null : (state.detailReason ?? DETAIL_WORDS.unsupported)),
  'copy-params': (state) => (state.canCopy === false ? w().common.noClipboard : null),
  upscale: (state) => (state.canUpscale ? null : w().web.widgets.cPreview.refusal.alreadyBig),
  reveal: (state) => {
    if (state.anonymous) {
      return w().web.widgets.cPreview.refusal.notInSession;
    }
    return state.canReveal ? null : w().common.pcOnly;
  },
  // the delete for good of a device that is not this PC waits for the right «Видалити назавжди»
  purge: (state) => (state.canPurge ? null : w().web.shared.lib.remoteDoor.rightOff),
};

/** Why every action rests whatever it is: the area mode is on, or the stage shows a version still being drawn. Null when neither. */
function restingReason(state: ReasonFacts): string | null {
  if (state.area) {
    return w().common.whileArea;
  }
  return state.making === true ? w().web.widgets.cPreview.refusal.stillMaking : null;
}

/** Why `id` cannot work now, or null. */
function reasonFor(id: ActionId, state: ReasonFacts): string | null {
  const resting = restingReason(state);
  if (resting !== null) {
    return resting;
  }
  if (state.trash && !worksInTrash(id)) {
    return VERSION_WORDS.trashed;
  }
  if (needsRequest(id) && !state.hasRequest) {
    return noRequest();
  }
  const own = OWN_REASONS[id]?.(state) ?? null;
  if (own !== null) {
    return own;
  }
  const refusal = refusalOf(id, state);
  if (refusal !== undefined) {
    return refusal.line;
  }
  return state.held && isHeld(id, state.held) ? HOLD_WORDS[state.held] : null;
}

/** The act each place of the panel's drop is, as the viewer's keys know it: the base is «Правити» (E), the reference «У референси» (R). */
const PLACE_ACTIONS = { base: 'edit', ref: 'ref' } as const satisfies Record<
  DropSide['key'],
  ActionId
>;

/**
 * The two places «У референси» offers while the panel's model edits from a base: the drop's own words and icons (`dropSides`), each row's keycap its
 * direct key and its reason the one its act would be refused with (a full stack refuses the reference, never the base).
 */
export function refPlaces(state: ReasonFacts): [RefPlace, RefPlace] {
  const [base, reference] = dropSides().map((side): RefPlace => {
    const act = PLACE_ACTIONS[side.key];
    const { kbd } = frameActionWords(act);
    return {
      key: side.key,
      icon: side.icon,
      label: side.label,
      ...(kbd === undefined ? {} : { kbd }),
      reason: reasonFor(act, state),
    };
  }) as [RefPlace, RefPlace];
  return [base, reference];
}

/** The rows of the menu «У референси» opens (`ActionSpec.places`): a refused place stands disabled with its reason, as the shared menu draws one. */
export function refPlaceEntries(places: readonly RefPlace[]): MenuEntry[] {
  return places.map((place) => ({
    value: place.key,
    label: place.label,
    icon: place.icon,
    ...(place.kbd === undefined ? {} : { kbd: place.kbd }),
    ...(place.reason === null ? {} : { disabled: true, hint: place.reason }),
  }));
}

/** The buttons of the row, in their places: the same whether the frame is live or in the trash (the last one is «У кошик» or, in the trash, «Відновити»). */
const BUTTONS: readonly ActionId[] = [
  'ref',
  'prompt',
  'variants',
  'detail',
  'upscale',
  'cutout',
  'trash',
];

/**
 * The viewer's action row: every icon stands in its place always; one that cannot work now is disabled and its reason
 * is its tooltip's second line, never a hole or a hidden icon. The words, icons and keys are the frame menu's
 * (`frameActionWords`); which actions need a request and which work in the trash are its rules too. «Правити ділянку» is not here: it floats over the
 * picture. While the area mode is on every action is refused (`WHILE_AREA`). The row: у референси, промт у поле, згенерувати ще раз, деталізувати, збільшити до 2048, вирізати фон, у кошик, then «⋯» (`more`) with збільшити… (its second menu: ×2, ×4, a typed side), копіювати параметри, зберегти як…
 * and показати в теці (or «Зберегти в колекцію…» in the anonymous session). A trashed frame has the same row: what makes a new frame is
 * refused («У кошику»), «Відновити» stands where «У кошик» does, and «Видалити назавжди» (red) ends «⋯».
 */
export function actionRow(state: ActionState): ActionSpec[] {
  const places = state.editsBase === true ? refPlaces(state) : undefined;
  const reasonOf = (id: ActionId): string | null =>
    id === 'ref' && places?.some((place) => place.reason === null) === true
      ? null
      : reasonFor(id, state);
  const spec = (id: ActionId, more = false): ActionSpec => {
    const { danger, ...rest } = words(id);
    const reason = reasonOf(id);
    const refusal = refusalOf(id, state);
    // the refusal is drawn only where it is what refuses the act
    const shown = reason !== null && reason === refusal?.line ? refusal : undefined;
    return {
      id,
      ...rest,
      reason,
      ...(danger === true ? { danger } : {}),
      ...(id === 'ref' && places !== undefined ? { places } : {}),
      ...(more ? { more } : {}),
      ...(shown === undefined ? {} : { refusal: shown }),
    };
  };
  // the trash has no «Зберегти в колекцію…» (a trashed frame is restored first): «Показати в теці», refused in a session
  const place: ActionId = state.anonymous && !state.trash ? 'move' : 'reveal';
  const buttons = BUTTONS.map((id) => (state.trash && id === 'trash' ? 'restore' : id));
  const more: ActionId[] = [
    'upscale-to',
    'copy-params',
    'save',
    place,
    ...(state.trash ? (['purge'] as const) : []),
  ];
  return [...buttons.map((id) => spec(id)), ...more.map((id) => spec(id, true))];
}
