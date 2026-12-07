import { DEFAULT_ASPECT, MAX_SEEDS_PER_REQUEST } from '@onart/contracts';
import { defineStore } from 'pinia';
import { reactive, toRefs } from 'vue';

import {
  addToRefs,
  baseAppliedAfter,
  boxesAfter,
  carriedOver,
  maskAfter,
  modelSettings,
  moveInRefs,
  removeFromRefs,
  restoreToRefs,
} from './draft-logic.ts';
import { watchBurst } from './draft-burst.ts';
import { createPanels } from './draft-panels.ts';
import { profileCfg, profileSettings } from './profiles.ts';
import { ownRefUrls } from './ref-urls.ts';
import { resetSize } from './size.ts';

import type { DraftRef, RefList, RefsAdded } from './draft-logic.ts';
import type { DraftParams } from './frame-params.ts';
import type { ProfileChoice } from './profiles.ts';
import type { SizeState } from './size.ts';
import type { LlmTaskId, ModelInfo, PromptSampling } from '@onart/contracts';

/** The count the panel starts with. */
const DEFAULT_COUNT = 2;

/** The fewest and the most frames one request makes from the panel: the count stepper. */
export const COUNT_RANGE = { min: 1, max: MAX_SEEDS_PER_REQUEST } as const;

/** Everything the user is composing; see `useDraftStore`. */
interface DraftState extends DraftParams {
  count: number;
  detailsOpen: boolean;
  /** Counts up when something asks the prompt field to take focus (an edit starts). */
  promptFocus: number;
  /** The focus the prompt took last also selected its text, so typing replaces it (an edit starts on the old words). */
  promptSelect: boolean;
  /** The «Задум»: what is told to the assistant to write or to change. Not part of any request. */
  idea: string;
  /**
   * In an edit a ratio tile was pressed: until then the lit tile and the sliders follow the base picture's own shape. Reset
   * when the first reference changes or a profile is applied.
   */
  ratioPicked: boolean;
  /**
   * The language model is working on the prompt (✦ «Написати / Виправити промт» or «Промт із зображення»): ✦ shows busy
   * and both entry points refuse a second call. Not part of any request.
   */
  helperBusy: boolean;
  /**
   * The queue id (`llm_…`) of the helper call that runs: chosen by the SPA and sent with the call, so
   * ✦ finds its own task in `queue.status` and says «чекає GPU» or «пише промт». Null while no call runs.
   */
  helperTaskId: LlmTaskId | null;
  /**
   * The helper's sampling values the user moved in «Детальніше» → «Асистент»: only those that differ from the
   * active helper model's own; they ride every helper call of this draft (`helperSamplingOf`) and are stored nowhere.
   */
  helperSampling: PromptSampling;
  /**
   * The studio's draft for the workspace on screen is still on its way (set by `keepDraft`): the panel chooses no start model
   * until it has come, so a model chosen at once does not stand over the draft's. Not part of any request.
   */
  waiting: boolean;
}

/** The panel as it starts: what a draft goes back to where nothing is saved. */
const initialState = (): DraftState => ({
  modelId: null,
  profileKey: null,
  prompt: '',
  negative: '',
  negativeOn: false,
  style: '',
  transparent: false,
  refs: [],
  base: false,
  baseApplied: false,
  images: {},
  startImage: false,
  strength: null,
  mask: null,
  boxes: [],
  loras: [],
  aspect: DEFAULT_ASPECT,
  size: null,
  sizeLocked: true,
  sizeRatio: null,
  sizeBase: null,
  sizeLong: false,
  count: DEFAULT_COUNT,
  steps: 0,
  cfg: 1,
  sampler: null,
  scheduler: null,
  params: {},
  seed: '',
  seedFixed: false,
  detailsOpen: false,
  promptFocus: 0,
  promptSelect: false,
  idea: '',
  ratioPicked: false,
  helperBusy: false,
  helperTaskId: null,
  helperSampling: {},
  waiting: false,
});

/** What `assign` takes: the fields of a request and the two panel values beside them (the count, a ratio tile pressed). */
export type DraftWrite = Partial<DraftParams> & { count?: number; ratioPicked?: boolean };

/** The size state of a draft as plain values (see `size.ts`). */
const sizeStateOf = (state: DraftState): SizeState => ({
  aspect: state.aspect,
  size: state.size,
  locked: state.sizeLocked,
  ratio: state.sizeRatio,
  base: state.sizeBase,
  long: state.sizeLong,
});

/**
 * What the user is composing (Pinia holds UI state): the model and profile in use, the
 * prompt and negative, the references, LoRAs and every number of the parameters panel. It is the one
 * place the panel, the gallery's intents and the generate button share. The store itself persists nothing: a route change or a switch of
 * project keeps it, and a reload keeps it only where `keepDraft` (draft-persist.ts) is started with a seam, which holds one draft per
 * workspace in the studio; otherwise it is a draft of this visit. `steps` and `cfg` stay 0 and 1 until `selectModel` fills them from `models.list`.

 * The panel belongs to its workspace: `state` is the panel of the workspace shown (`panelId`), and the panels of the other
 * workspaces opened in this page wait aside, each as it was left; `show` swaps them, so nothing of one panel reaches another and the
 * session's, which is never written to the studio, lives only here until `forget` takes it away at the session's end.
 */
export const useDraftStore = defineStore('draft', () => {
  const state = reactive<DraftState>(initialState());
  const { panelId, pinned, heldRefs, show, forget } = createPanels(state, initialState);

  // the panel's fields enter the action history as one row per burst of changes; the object URLs of uploaded pictures (references and named inputs) are revoked by their owner
  watchBurst(state, pinned, () => panelId.value);
  ownRefUrls(heldRefs);

  const sizeState = (): SizeState => sizeStateOf(state);

  /** Takes a size state from `size.ts`: a ratio tile chosen, a slider moved, the lock pressed. A pick of a tile is marked after it. */
  function applySize(next: SizeState): void {
    state.ratioPicked = false;
    state.aspect = next.aspect;
    state.size = next.size === null ? null : { ...next.size };
    state.sizeLocked = next.locked;
    state.sizeRatio = next.ratio;
    state.sizeBase = next.base;
    state.sizeLong = next.long;
  }

  /** Sets every value a profile sets; the rest keeps what was chosen. The size and «Розмір» go back to the profile's own. */
  function applyProfile(choice: ProfileChoice, info: ModelInfo): void {
    applySize(resetSize(state.aspect));
    Object.assign(state, profileSettings(choice, info, state.negativeOn));
  }

  /**
   * Switches to a model and starts on `choice`, its default profile; what the new model can hold of the panel stays (the steps in its
   * range, the size on its nearest sides, the seed), the rest is the profile's.
   */
  function selectModel(info: ModelInfo, choice: ProfileChoice): void {
    const before = { ...state }; // what the panel held, before the model's own values replace it
    Object.assign(state, modelSettings(info, state));
    applyProfile(choice, info);
    Object.assign(state, carriedOver(before, info));
  }

  /**
   * Opens or closes the negative prompt. Opening enables it and moves cfg to the profile's «with
   * negative» value, closing disables it and moves it back; the text stays. This is not a manual change.
   */
  function setNegativeOn(on: boolean, choice: ProfileChoice): void {
    state.negativeOn = on;
    state.cfg = profileCfg(choice, on);
  }

  /** Adds references (`addToRefs`); gives those really added and a duplicate's place. The caller marks the session's pictures first. */
  function addRefs(items: readonly DraftRef[], asBase = false): RefsAdded {
    const out = addToRefs(state, items, asBase);
    setRefs(out);
    state.baseApplied &&= !asBase; // «Правити» is the user's own base
    return out;
  }

  /**
   * Takes a new list of references; once the first one is another picture, an applied base stops counting and the ratio picked for the old one is dropped.
   * The painted area belongs to its base: it goes with a base that is replaced, removed or switched off.
   */
  function setRefs({ refs, base }: RefList): void {
    state.baseApplied = baseAppliedAfter(state.baseApplied, state.refs, refs);
    state.ratioPicked &&= state.refs[0]?.id === refs[0]?.id;
    state.mask = maskAfter(state.mask, state.refs, { refs, base });
    state.boxes = boxesAfter(state.boxes, state.refs, { refs, base });
    state.refs = refs;
    state.base = base;
    state.startImage &&= base; // a start image is a base; without one it goes
  }

  /** Removes the references with these ids (the remove ×, and undoing an add). */
  function removeRefs(ids: readonly string[]): void {
    setRefs(removeFromRefs(state, ids));
  }

  /** Undoing a removal: the reference back at its place, edit mode and (once it is the first again) `baseApplied` as they were. */
  function restoreRef(item: DraftRef, index: number, base: boolean, baseApplied: boolean): void {
    setRefs(restoreToRefs(state, item, index, base));
    state.baseApplied ||= baseApplied && state.refs[0]?.id === item.id;
  }

  /** The circle at `from` was dragged to place `to`: the order changes, edit mode stays (the first one is its base). */
  function moveRef(from: number, to: number): void {
    setRefs(moveInRefs(state, from, to));
  }

  /** Puts these values into the draft (a frame's parameters, or «Скасувати» of that); nothing else changes. */
  function assign(values: DraftWrite): void {
    Object.assign(state, values);
  }

  /** Asks the prompt field to take focus; `select` also selects its text, so the next words replace it. */
  function focusPrompt(select = false): void {
    state.promptSelect = select;
    state.promptFocus += 1;
  }

  return {
    ...toRefs(state),
    applyProfile,
    sizeState,
    applySize,
    selectModel,
    setNegativeOn,
    addRefs,
    panelId,
    pinned,
    show,
    forget,
    removeRefs,
    restoreRef,
    moveRef,
    assign,
    focusPrompt,
  };
});
