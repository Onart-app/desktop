import { w } from '../../i18n/index.ts';
import { computed, readonly, shallowReactive, shallowRef, watch } from 'vue';

import { backendLost } from '../../api/index.ts';
import {
  ACT_BUTTONS,
  ActRefused,
  DEAD_REASONS,
  deadRowText,
  leadOf,
  notify,
  recordAct,
  shownSide,
  useActStore,
} from '../../lib/index.ts';

import type { ComputedRef, Ref } from 'vue';
import type { ActDirection, ActFlip, ActLead, ActOutcome } from '../../lib/index.ts';

/** What every toast has. */
interface ToastBase {
  /** One short sentence: what happened («Кадр у кошику»). It is the row's label in the action history. */
  text: string;
  /** How long it stays, in ms; {@link TOAST_TTL_MS} by default. */
  ttl?: number;
  /**
   * Called once when the toast goes without its «Скасувати» pressed (its time ran out, the × closed it, a newer toast pushed it
   * out): the point where a deferred act that the undo could still stop becomes final. The row of an `undo` toast is dead after it.
   */
  settle?: () => void;
  /**
   * Toasts of one slot replace each other in place (the key presses' answers): never two contradictory ones on screen. Without a slot a
   * toast's identity is its text and its button, so an identical toast never stands twice (see {@link toastKey}).
   */
  slot?: string;
  /**
   * The toast tells that a call failed for a reason the interface could not know (the network gone during a save): the failure also
   * stays in «Сповіщення» as a `failed` row until he deletes it. A hint, an offer or a refusal the interface can prevent is not marked.
   */
  failed?: boolean;
}

/** A toast that only tells. */
export interface PlainToast extends ToastBase {
  undo?: undefined;
  redo?: undefined;
  action?: undefined;
  tally?: undefined;
}

/**
 * A toast of an act the user can roll back: «Скасувати» runs `undo` (through the action history, which also lists the act as a row
 * and flips it with `redo` later). Both sides are required together, and so is what gives the row its icon (`ActLead`: a `mark`, the
 * `frames` the act is about, or both).
 */
export type UndoToast = UndoToastBase & ActLead;

/** The parts of an {@link UndoToast} beside its `ActLead`. */
interface UndoToastBase extends ToastBase {
  undo: ActFlip;
  redo: ActFlip;
  /** The row's label when the toast's text is not fit for it (a model's note may quote the prompt); the text by default. */
  label?: string;
  /** A server hold's end (ms): past it the row is dead. */
  expires?: number;
  /** What the act was about, for the row's tooltip in the list (a project's name, the head of a prompt). */
  detail?: string | undefined;
  /** What the press toast of Ctrl+Z says once the act is rolled back («Кадр повернуто»); «Скасовано — <text>» by default. */
  undone?: string | undefined;
  /** A button beside «Скасувати» («Показати»): pressing it closes the toast with the act settled, so the act stays done. */
  beside?: ToastAction;
  action?: undefined;
  /**
   * Set when the act words a count («Кадр у кошику», «3 кадри у кошику»): a series of the acts of one `kind` is then one toast whose words
   * are `say` of the sum of their counts, where the same words twice would only count «×N».
   */
  tally?: Tally;
}

/** How an act that words a count merges with the acts of its series. */
export interface Tally {
  /** What series it belongs to: only acts of one kind merge. */
  kind: string;
  /** How many this act is («Кадр» is 1, «3 кадри» is 3). */
  count: number;
  /** The words of a total («2 кадри у кошику»). */
  say: (total: number) => string;
}

/**
 * One act of a toast's series: its history row, what the act settles when the toast ends without its undo, and its share of the count
 * the toast's words carry.
 */
export interface SeriesPart {
  readonly act: string;
  readonly settle: (() => void) | undefined;
  readonly tally: number;
}

/** The one button of a toast that is not an undo («Показати», «Оновити», «У памʼять»): it records nothing in the history. */
export interface ToastAction {
  /** The button's label. */
  label: string;
  /** Called when it is pressed, then the toast closes (without settling). */
  run: () => void;
}

/** A toast with a button of its own that undoes nothing. */
export interface ActionToast extends ToastBase {
  action: ToastAction;
  undo?: undefined;
  redo?: undefined;
  tally?: undefined;
}

/** What a toast is made of: plain, with an undo (a row of the history), or with an action. */
export type ToastOptions = PlainToast | UndoToast | ActionToast;

/**
 * A toast on screen; `act` is the id of the newest history row it belongs to, `key` its identity ({@link toastKey}) and `count` how many
 * times the same toast came while it stood («Прибрано ×3»). `parts` are the acts of its series, oldest first (none for a toast without an
 * undo): its «Скасувати» undoes every one, and its end settles every one.
 */
export type ToastItem = ToastOptions & {
  readonly id: number;
  readonly act?: string;
  readonly key: string;
  readonly count: number;
  readonly parts: readonly SeriesPart[];
};

/** The button a toast offers, or undefined for a plain one. */
export function toastButton(toast: ToastOptions): string | undefined {
  if (toast.undo !== undefined) {
    return ACT_BUTTONS.undo;
  }
  return toast.action?.label;
}

/**
 * The identity of a toast: its slot, else its tally's kind (acts that word a count), else its text, with its button. Toasts of one
 * identity replace each other in place; the acts with an undo among them merge into a series.
 */
function toastKey(toast: ToastOptions): string {
  if (toast.slot !== undefined) {
    return toast.slot;
  }
  const same = toast.tally === undefined ? toast.text : `tally:${toast.tally.kind}`;
  return `${same}\u0000${toastButton(toast) ?? ''}`;
}

/** The slot of the answers to a key press or a flip of the list: one stands at a time, the newest. */
export const ACT_SLOT = 'act';

/** How long a toast stays, plain or with a button: also how long a deferred act waits for its «Скасувати» (the journal and Ctrl+Z undo it after). */
export const TOAST_TTL_MS = 2000;
/**
 * How long a deferred act that cannot be undone once it runs (the anonymous session's delete, which purges the files) waits before
 * it becomes final. It is its own clock, not the toast's: the toast shows for {@link TOAST_TTL_MS} and goes, while the journal row and
 * Ctrl+Z still undo the act through this grace, which the short toast alone would cut to 2 s.
 */
export const DISCARD_GRACE_MS = 12_000;
/**
 * The `ttl` of a toast that stays as long as what it is about does (a frame that waits for its model): the longest a timer may count
 * (2³¹ − 1 ms, about 25 days), no cap of the wait. Such a toast has a × of its own, since no clock closes it.
 */
export const UNTIL_SETTLED_MS = 2_147_483_647;
/** The most toasts on screen at once: the oldest goes first. */
const MAX_TOASTS = 3;

let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const items = shallowReactive<ToastItem[]>([]);

/** The toasts on screen, oldest first; the host renders them. */
export const toasts: readonly ToastItem[] = items;

/** Removes a toast and stops its clock; the toast, or undefined for an unknown id. */
function remove(id: number): ToastItem | undefined {
  clearTimeout(timers.get(id));
  timers.delete(id);
  const index = items.findIndex((toast) => toast.id === id);
  return index >= 0 ? items.splice(index, 1)[0] : undefined;
}

/**
 * Closes a toast (the timer and the × end here; an undo has its own way, `undoToast`) and lets it settle; unknown ids are ignored.
 * The row of a toast that had a `settle` is dead once it ran: the act it could stop is final.
 */
export function dismissToast(id: number): void {
  const toast = remove(id);
  if (toast !== undefined) {
    settleToast(toast);
  }
}

/**
 * The window changed side: the toasts of the side it left go, so nothing of it stays on the other side's screen. A toast whose
 * deferred act can still be undone is not settled at once: the act keeps its own clock, and settles as the toast's time would have ended it.
 */
function retireToasts(): void {
  for (const toast of [...items]) {
    remove(toast.id);
    if (toast.settle !== undefined || toast.parts.some((part) => part.settle !== undefined)) {
      setTimeout(() => {
        settleToast(toast);
      }, toast.ttl ?? TOAST_TTL_MS);
    }
  }
}
watch(shownSide, retireToasts, { flush: 'sync' });

/** Lets a toast that went without its undo settle, and marks its row dead: the act it could stop is final. */
function settleToast(toast: ToastItem): void {
  if (toast.parts.length === 0) {
    toast.settle?.();
    return;
  }
  // a series settles every act it holds, each by its own handle
  for (const part of toast.parts) {
    if (part.settle !== undefined) {
      part.settle();
      useActStore().markDead(part.act, DEAD_REASONS.settled);
    }
  }
}

/**
 * Puts `options` in the place of `held`, the toast at `index` (same id). The clock starts again only if it was running: a toast held
 * under the pointer stays held (`releaseToast` arms it).
 */
function putInPlace(index: number, held: ToastItem, options: ToastOptions, extra: ItemExtra): void {
  const running = timers.has(held.id);
  items.splice(index, 1, itemOf(options, held.id, extra));
  if (running) {
    arm(held.id, options);
  }
}

/**
 * Puts `options` in the place of the toast at `index` (same id, a new row for an `undo`). The replaced toast settles, as when a newer one
 * pushes it out.
 */
function replaceToast(index: number, options: ToastOptions): number {
  const replaced = items[index];
  if (replaced === undefined) {
    return -1;
  }
  // the same words again count up; other words under the same slot start from one
  const count = replaced.text === options.text ? replaced.count + 1 : 1;
  putInPlace(index, replaced, options, { count });
  settleToast(replaced);
  return replaced.id;
}

/** The sum of the counts of a series. */
function tallyOf(parts: readonly SeriesPart[]): number {
  return parts.reduce((sum, part) => sum + part.tally, 0);
}

/**
 * Whether `options` joins the series of `held` instead of replacing it: both are acts with an undo, no slot asks to replace, and either
 * both settle when the toast ends or neither does (a series that settled only in part would purge an act the button cannot stop).
 */
function joins(held: ToastItem, options: ToastOptions): options is UndoToast {
  return (
    options.slot === undefined &&
    options.undo !== undefined &&
    held.parts.length > 0 &&
    (held.parts[0]?.settle !== undefined) === (options.settle !== undefined)
  );
}

/**
 * Adds an act to the series of the toast at `index` (same id): its words carry the sum where the act words a count, else the count of
 * «×N» goes up; its «Скасувати» now undoes every act of the series, and its end settles every one. The clock starts again only if it was
 * running, as a replaced toast's.
 */
function joinSeries(index: number, options: UndoToast): number {
  const held = items[index];
  if (held === undefined) {
    return -1;
  }
  const total = options.tally === undefined ? 0 : tallyOf(held.parts) + options.tally.count;
  const shown = options.tally === undefined ? options.text : options.tally.say(total);
  const count = options.tally === undefined ? held.count + 1 : 1;
  putInPlace(index, held, options, { count, shown, before: held.parts });
  return held.id;
}

/**
 * A flip of one row of a series through the key or the list takes that act out of its toast, which goes on with the others (its words
 * carry the sum of those left); the toast of a single act goes down. Nothing settles: the flip has stopped what the act was to settle.
 */
function leaveSeries(id: number, act: string): void {
  const index = items.findIndex((toast) => toast.id === id);
  const toast = items[index];
  const rest = toast?.parts.filter((part) => part.act !== act);
  if (toast === undefined || rest === undefined || rest.length === toast.parts.length) {
    return;
  }
  const newest = rest.at(-1);
  if (newest === undefined) {
    remove(id);
    return;
  }
  const text = toast.tally === undefined ? toast.text : toast.tally.say(tallyOf(rest));
  items.splice(index, 1, {
    ...toast,
    act: newest.act,
    parts: rest,
    text,
    count: toast.tally === undefined ? Math.max(1, toast.count - 1) : 1,
  });
}

/** Arms the close timer of a toast: `ttl`, else {@link TOAST_TTL_MS}. */
function arm(id: number, options: ToastOptions): void {
  clearTimeout(timers.get(id));
  const ttl = options.ttl ?? TOAST_TTL_MS;
  timers.set(
    id,
    setTimeout(() => {
      dismissToast(id);
    }, ttl),
  );
}

/** What an item takes besides its options: how many times it came, the words it shows and the acts before it. */
interface ItemExtra {
  count: number;
  /** The words on screen when they are not the act's own (a merged series' sum). */
  shown?: string;
  /** The acts of the series it joins. */
  before?: readonly SeriesPart[];
}

/**
 * The toast as it stands on screen. One with an `undo` also enters the action history as a row (`recordAct`, label = its own text) that
 * belongs to the toast: a flip of the row through a key or the list takes its act out of the toast without settling it.
 */
function itemOf(options: ToastOptions, id: number, extra: ItemExtra): ToastItem {
  const key = toastKey(options);
  const { count, shown = options.text, before = [] } = extra;
  if (options.undo === undefined) {
    return { ...options, id, key, count, parts: [] };
  }
  const owner = { act: '' };
  owner.act = recordAct({
    label: options.label ?? options.text,
    undo: options.undo,
    redo: options.redo,
    ...(options.expires === undefined ? {} : { expires: options.expires }),
    ...(options.detail === undefined ? {} : { detail: options.detail }),
    ...leadOf(options),
    ...(options.undone === undefined ? {} : { undone: options.undone }),
    release: () => {
      leaveSeries(id, owner.act);
    },
  });
  const part: SeriesPart = {
    act: owner.act,
    settle: options.settle,
    tally: options.tally?.count ?? 0,
  };
  return {
    ...options,
    text: shown,
    id,
    key,
    count,
    act: owner.act,
    parts: [...before, part],
  };
}

/**
 * Shows a toast and returns its id; a toast is the moment and writes no record, except one marked `failed` (a call that failed), which also
 * writes a `failed` row in «Сповіщення». Destructive or replacing actions run at once and call this
 * with an `undo` (undo, not confirm). One feedback per event: never a toast and a
 * pulse together. At most three stay; a fourth pushes the oldest out. A toast of the identity of one on screen (its slot, else its text
 * and button, {@link toastKey}) takes that one's place in place, with its time started again and its count up by one. Acts with an
 * `undo` and no slot join a series instead: each records its row, the toast's «Скасувати» undoes every one and its end settles every
 * one ({@link joinSeries}). A toast whose pending act settles (`settle`) and cannot join a series stands beside the held one, since taking its
 * place would settle that one before its time is up. While the backend does not answer ({@link backendLost}) a `failed` toast says
 * {@link BACKEND_LOST} in place of its own words, so the outage is one toast and one row, not one per call.
 */
export function showToast(given: ToastOptions): number {
  // a call that failed while the backend does not answer failed for that reason, whatever its site words
  const options: ToastOptions =
    given.failed === true && backendLost() ? { ...given, text: w().common.backendLost } : given;
  if (options.failed === true) {
    notify({ text: options.text, tone: 'failed' });
  }
  const at = items.findIndex((toast) => toast.key === toastKey(options));
  const held = items[at];
  if (held !== undefined) {
    if (joins(held, options)) {
      return joinSeries(at, options);
    }
    // an act that settles and cannot join stands beside the held one, and so does one that would take the place of acts still
    // pending: taking it would settle them before their time is up
    const pending = held.parts.some((part) => part.settle !== undefined);
    if (options.slot !== undefined || (options.settle === undefined && !pending)) {
      return replaceToast(at, options);
    }
  }
  const id = nextId;
  nextId += 1;
  items.push(itemOf(options, id, { count: 1 }));
  while (items.length > MAX_TOASTS) {
    const oldest = items[0];
    if (oldest !== undefined) {
      dismissToast(oldest.id);
    }
  }
  arm(id, options);
  return id;
}

/** Stops a toast's clock while the pointer or the focus is on it, so it never closes under the user's hand. */
export function holdToast(id: number): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
}

/** Starts a held toast's time again, in full. */
export function releaseToast(id: number): void {
  const toast = items.find((item) => item.id === id);
  if (toast !== undefined && !timers.has(id)) {
    arm(id, toast);
  }
}

/**
 * Runs a toast's undo and closes it (it does not settle: the undo has stopped what it was to settle). The undo is the toast's own
 * cancel in the action history (`cancelFromToast`): it waits for a flip that runs; the boundary row stands `undone` afterwards, an
 * older act's row is gone from the list. A series undoes every act it holds, each by its own handle and newest first: an act of
 * another toast between them stays done.
 */
export function undoToast(id: number): void {
  const toast = remove(id);
  if (toast !== undefined) {
    void cancelActs(toast.parts.map((part) => part.act).reverse());
  }
}

/** Cancels the history rows `ids` one after the other, in the order given; one that does not go through says so and the rest go on. */
async function cancelActs(ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    await cancelAct(id);
  }
}

/** Runs the button of an `action` toast and closes it (it does not settle); the button beside an undo settles the toast's acts, which stay done. */
export function runToastAction(id: number): void {
  const toast = remove(id);
  if (toast?.undo === undefined) {
    toast?.action?.run();
    return;
  }
  settleToast(toast);
  toast.beside?.run();
}

/** The label of the button a toast has beside its «Скасувати», or undefined. */
export function toastBeside(toast: ToastOptions): string | undefined {
  return toast.undo === undefined ? undefined : toast.beside?.label;
}

/** What a flip that did not go through says: the reason a row can never flip again, a refusal in its own words, or the plain line. */
function failureText(outcome: ActOutcome): string | null {
  if (outcome.kind !== 'failed' && outcome.kind !== 'dead') {
    return null;
  }
  if (outcome.kind === 'dead') {
    return deadRowText(outcome.reason, outcome.entry.label);
  }
  if (outcome.error instanceof ActRefused) {
    return outcome.error.message;
  }
  const cannot =
    outcome.direction === 'undo'
      ? w().web.shared.ui.toast.cannotUndo
      : w().web.shared.ui.toast.cannotRedo;
  return cannot(outcome.entry.label);
}

/** Says in a toast what a flip that did not go through came to (a dead row, a passing failure); a flip that went says nothing here. */
function reportFlip(outcome: ActOutcome): ActOutcome {
  const text = failureText(outcome);
  if (text !== null) {
    showToast({ text, slot: ACT_SLOT });
  }
  return outcome;
}

/** A toast's own cancel of the history row `id` (`cancelFromToast`), saying in a toast when it did not go through. */
async function cancelAct(id: string): Promise<ActOutcome> {
  return reportFlip(await useActStore().cancelFromToast(id));
}

/**
 * Walks the journal's boundary to right after the row `id` (`null`: the base) after the flip that runs now (`goTo`), and says one toast
 * when a flip failed on the way; a walk that went says nothing, the list is its answer.
 */
export async function goToAct(id: string | null): Promise<ActOutcome> {
  return reportFlip(await useActStore().goTo(id));
}

/**
 * Moves the boundary one row, as the keys ask (`undo`: the newest `done` row goes back; `redo`: the oldest `undone` comes back), and
 * says in a toast when it did not go through. `only` makes it go only if that row is the one (a toast's button).
 */
export async function flipLatestAct(direction: ActDirection, only?: string): Promise<ActOutcome> {
  return reportFlip(await useActStore().flipLatest(direction, only));
}

const anchorX = shallowRef<number | null>(null);

/** The x (viewport px) the toasts are centred on while a surface asks for it (see {@link setToastAnchor}); `null` is the window's centre. */
export const toastAnchor: Readonly<Ref<number | null>> = readonly(anchorX);

/**
 * Centres the toasts on `x` (viewport px) instead of the window's middle, or back on it with `null`. The gallery asks for its centre,
 * so a toast stands on the gallery's axis (the selection bar's too), not 80 px beside it when the left panel is open;
 * a screen that covers the gallery (the preview) takes it back through `--toast-x` (the host reads that first).
 */
export function setToastAnchor(x: number | null): void {
  anchorX.value = x;
}

const surfaceEl = shallowRef<HTMLElement | null>(null);
const surfaceEdgeRef = shallowRef<ToastSurfaceEdge>('inside');

/** Where the toasts stand against a surface: `inside` it, above its bottom edge (a window), or `above` it, their bottom on its top edge (a sheet). */
export type ToastSurfaceEdge = 'inside' | 'above';

/** The window the toasts stand inside while one covers the page (the settings window), or `null`: they stand on the page. */
export const toastSurface: ComputedRef<HTMLElement | null> = computed(() => surfaceEl.value);

/** How the toasts stand against {@link toastSurface}. */
export const toastSurfaceEdge: ComputedRef<ToastSurfaceEdge> = computed(() => surfaceEdgeRef.value);

/**
 * Makes the toasts stand by `el` (centred on it) while a surface covers the page, or back on the page with `null`: a toast beyond the
 * topmost surface's edge would stand over the backdrop. `inside` (the default; a window) puts them above its bottom edge; `above` (the
 * phone's bottom sheet) puts their bottom on its top edge, so they never cover it. It outranks the anchor and `--toast-x`.
 */
export function setToastSurface(el: HTMLElement | null, edge: ToastSurfaceEdge = 'inside'): void {
  surfaceEl.value = el;
  surfaceEdgeRef.value = edge;
}

/** Closes every toast (tests start every case clean). */
export function clearToasts(): void {
  for (const toast of [...items]) {
    dismissToast(toast.id);
  }
}

/** The history row a toast on screen belongs to (the id `showToast` returned asks), or undefined for a plain toast or one that is gone. */
export function toastAct(id: number): string | undefined {
  return items.find((toast) => toast.id === id)?.act;
}
