import { notify } from '../../shared/lib/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { dismissToast, showToast, toasts, UNTIL_SETTLED_MS } from '../../shared/ui/index.ts';
import { actFailed, partTargets, toastUnlessRoom } from './memory-acts.ts';
import { failureWord } from './memory-failure.ts';
import { fixedRefusalOf, splitByRoom } from './memory-fit.ts';
import { useMemoryReadingStore } from './memory-reading.ts';
import { alertOf } from './memory-view.ts';
import { useMemoryWindowStore } from './memory-window.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MemoryActResult, MemoryPartKey, ModelMemory } from '@onart/contracts';

/** A refusal of a load for room, as `memory.load` answers it. */
type NoRoom = MemoryActResult['refused'][number];

/**
 * The parts a submit waits for and whether the room lets them load. The studio places a load itself, so `vram` and `ram` of
 * `SubmitWaitingFor.offer` both read «У памʼять»: the offer is read into `canLoad` here, and `none` (no room at all) is `false`.
 */
interface Waiting {
  keys: readonly MemoryPartKey[];
  canLoad: boolean;
}

/** What a toast's button does: `act` loads the parts (answers the answer of `memory.load`), `onNone` opens the memory window. */
interface OfferHooks {
  act: (keys: readonly MemoryPartKey[]) => unknown;
  onNone: () => void;
}

const words = () => w().web.entities.memory;

/** An offer toast on screen: its id in the host, the parts it is about and what it says (a different word replaces it). */
interface Shown {
  id: number;
  keys: readonly MemoryPartKey[];
  text: string;
  canLoad: boolean;
}

/** The offer toast on screen for each set of parts (keyed by the parts' keys): a repeat press adds none while it shows. */
const onScreen = new Map<string, Shown>();

/**
 * A load pressed for a set of parts, until it ends: the parts are on their way, so no offer stands, but a failure of the load
 * must still be said. `armed` turns on once a reading shows the lane took the parts up (or their failure changed), so a failure left
 * from an earlier load is not taken for this one's.
 */
interface Pending {
  keys: readonly MemoryPartKey[];
  hooks: OfferHooks;
  /** The failures the parts carried in the first reading after the press, by part key; null until that reading comes. */
  before: Map<MemoryPartKey, string | null> | null;
  armed: boolean;
}

/** The loads waiting to end, by the parts' keys. */
const pending = new Map<string, Pending>();

/** The first `NO_ROOM` refusal of an act's answer, whatever else the act returned. */
function noRoomOf(result: unknown): NoRoom | undefined {
  if (typeof result !== 'object' || result === null || !('refused' in result)) {
    return undefined;
  }
  const refused: unknown = result.refused;
  return Array.isArray(refused)
    ? (refused as MemoryActResult['refused']).find((one) => one.code === 'NO_ROOM')
    : undefined;
}

/**
 * What a refused load turns the toast into: «Бракує RAM» with the window when RAM is what is short, else the lack of memory with the
 * window (its row says why). Never a second load: the studio already placed the part where it could.
 */
function offerAfter(refused: NoRoom): { canLoad: false; text: string } {
  return {
    canLoad: false,
    text:
      fixedRefusalOf(refused.room) ??
      (refused.room?.note === 'no-ram' ? words().noRam : words().offer.noRoomFor),
  };
}

/**
 * Shows the offer of a submit that waits for its model: one toast whose button loads the missing parts in one click or, with no
 * room, opens the memory window (`onNone`). A second call for the same parts while that toast is still on screen (not closed, not
 * pushed out by three newer ones) adds none (one feedback per event); one that says something else (a refusal after a click on a
 * row, a load that failed) takes its place, and `retry` words its button. When the click's answer refuses for room (it changed
 * meanwhile), the toast is replaced by `offerAfter`'s (the window's «Памʼять»). `act` returns the answer of `memory.load`; any
 * other refusal is its own business. Frames wait for the parts, so the toast stays until they are settled (`settleOffers`) or the
 * user closes it. A load made from the memory window raises none: its row says why in its lasting line and offers the way out in its
 * trailing slot.
 */
function showOfferToast(waiting: Waiting, hooks: OfferHooks, text?: string, retry = false): void {
  const label = retry
    ? w().common.retry
    : waiting.canLoad
      ? w().common.toMemory
      : words().offer.window;
  const key = waiting.keys.join('|');
  const said = text ?? (waiting.canLoad ? words().view.modelNotLoaded : words().offer.noRoomFor);
  const shown = onScreenFor(key);
  if (shown?.text === said && shown.canLoad === waiting.canLoad) {
    return;
  }
  if (shown !== undefined) {
    dismissToast(shown.id);
  }
  const id = showToast({
    text: said,
    action: {
      label,
      run: () => {
        onScreen.delete(key);
        pressOffer(waiting, hooks);
      },
    },
    ttl: UNTIL_SETTLED_MS,
  });
  onScreen.set(key, { id, keys: waiting.keys, text: said, canLoad: waiting.canLoad });
}

/** The offer toast on screen for a set of parts; one the host closed or pushed out is forgotten. */
function onScreenFor(key: string): Shown | undefined {
  const shown = onScreen.get(key);
  return shown !== undefined && toasts.some((toast) => toast.id === shown.id) ? shown : undefined;
}

/** How a part's failure reads, to tell a new one from the one that stood before: null while it has none. */
const failureOf = (part: ModelMemory['parts'][number]): string | null =>
  part.state === 'failed' ? `${part.error?.code ?? ''}|${part.error?.message ?? ''}` : null;

/**
 * Whether the memory the last reading shows has room for at least one of the parts (the status's own verdict, `part.fit`); true when
 * there is no reading or no verdict, so the press goes to its turn, which judges again.
 */
function roomFor(keys: readonly MemoryPartKey[]): boolean {
  const memory = useMemoryReadingStore().reading;
  return memory === undefined || splitByRoom(memory, keys).go.length > 0;
}

/**
 * The toast of a load the memory has no room for, without asking the studio: «Бракує памʼяті для моделі» with «Памʼять», which opens the
 * window whose rows say who holds it. Answers the toast's id.
 */
export function toastNoRoom(): number {
  return showToast({
    text: words().offer.noRoomFor,
    action: {
      label: words().offer.window,
      run: () => {
        useMemoryWindowStore().show();
      },
    },
  });
}

/**
 * A press of an offer toast's button: the window for «Памʼять», else the load, whose refusal for room rewords the toast (`offerAfter`).
 * The reading may already say no part has room (the toast was drawn a moment before): the toast then turns into «Памʼять» with no call.
 */
function pressOffer(waiting: Waiting, hooks: OfferHooks): void {
  if (!waiting.canLoad) {
    hooks.onNone();
    return;
  }
  if (!roomFor(waiting.keys)) {
    showOfferToast({ keys: waiting.keys, canLoad: false }, hooks);
    return;
  }
  const key = waiting.keys.join('|');
  pending.set(key, { keys: waiting.keys, hooks, before: null, armed: false });
  void Promise.resolve(hooks.act(waiting.keys)).then((result) => {
    const refused = noRoomOf(result);
    if (refused !== undefined) {
      pending.delete(key);
      const next = offerAfter(refused);
      showOfferToast({ keys: waiting.keys, canLoad: next.canLoad }, hooks, next.text);
    }
  });
}

/** Whether the parts of `keys` are all settled in `memory`: gone from the reading, needed by no job, or held, loading or waiting for the lane. */
function settledIn(memory: ModelMemory, keys: readonly MemoryPartKey[]): boolean {
  return keys.every((partKey) => {
    const part = memory.parts.find((candidate) => candidate.key === partKey);
    return (
      part === undefined ||
      part.neededBy === 0 ||
      (part.state !== 'absent' && part.state !== 'failed')
    );
  });
}

/**
 * Turns a pressed load that has failed into a toast saying why, with a button that tries again: the offer's own toast has
 * closed at the press, and a failure that only reddens the rows tells nothing. Returns true when the load is over (it failed, was
 * done, or nothing needs it any more).
 */
function reportFailure(memory: ModelMemory, one: Pending): boolean {
  const parts = memory.parts.filter((part) => one.keys.includes(part.key));
  one.before ??= new Map(parts.map((part) => [part.key, failureOf(part)]));
  if (parts.some((part) => part.state === 'waiting' || part.state === 'loading')) {
    one.armed = true;
    return false;
  }
  const { before } = one;
  const failed = parts.find(
    (part) =>
      failureOf(part) !== null && (one.armed || failureOf(part) !== (before.get(part.key) ?? null)),
  );
  if (failed !== undefined) {
    const cause = failureWord(failed.error ?? { code: '', message: '' }, failed.role);
    showOfferToast(
      { keys: one.keys, canLoad: true },
      one.hooks,
      words().offer.failedBecause(cause),
      true,
    );
    return true;
  }
  return settledIn(memory, one.keys);
}

/** The toast of the engine exit that stands now: its id and the moment of the exit, which tells one exit from the next. */
let alertToast: { id: number; at: string } | null = null;

/**
 * The toast of an engine exit that left frames waiting: it says the cause and goes by the toast clock (the state stays in the memory pill
 * and window, and in «Сповіщення»), with «Памʼять», which opens the window whose first row loads what the frames need, and a `failed` row in «Сповіщення» with
 * the same press. One toast per exit: one closed by hand does not come back.
 */
function settleAlert(memory: ModelMemory): void {
  const alert = alertOf(memory);
  const at = memory.engine?.alert?.at;
  if (alert === null || at === undefined) {
    if (alertToast !== null) {
      dismissToast(alertToast.id);
      alertToast = null;
    }
    return;
  }
  if (alertToast?.at === at) {
    return;
  }
  const previous = alertToast;
  if (previous !== null) {
    dismissToast(previous.id);
  }
  const openWindow = (): void => {
    useMemoryWindowStore().show();
  };
  // the exit is a failure he must know even after the toast has gone: its row stays in «Сповіщення» until he deletes it
  notify({ text: alert.text, tone: 'failed', action: openWindow });
  alertToast = {
    id: showToast({
      text: alert.text,
      action: { label: words().offer.window, run: openWindow },
    }),
    at,
  };
}

/**
 * Closes the offer toasts whose parts are no longer missing: every one of their parts has left the memory status, is held, loading
 * or waiting for the lane (a load is on its way, the frames no longer wait for a click) or is needed by no job (`neededBy` 0: the frames
 * that waited were cancelled). A toast the host already dropped is forgotten. A load pressed that then failed raises its toast
 * with the cause (`reportFailure`), and an engine exit that left frames waiting raises its own (`settleAlert`). The memory pill's owner
 * calls it with each reading.
 */
export function settleOffers(memory: ModelMemory): void {
  for (const [key, one] of onScreen) {
    if (!toasts.some((toast) => toast.id === one.id)) {
      onScreen.delete(key);
      continue;
    }
    if (settledIn(memory, one.keys)) {
      dismissToast(one.id);
      onScreen.delete(key);
    }
  }
  for (const [key, one] of pending) {
    if (reportFailure(memory, one)) {
      pending.delete(key);
    }
  }
  settleAlert(memory);
}

/**
 * The toast of a frame that waits for working room the studio's own helper holds (`waitingFor.room` with the holder
 * `llm`): «VRAM тримає асистент» and the one click that frees it. It lives as long as the spell of waiting; the caller closes
 * it with `dismissToast` when the spell ends. Answers the toast's id.
 */
export function showHolderToast(unloadHelper: () => void): number {
  return showToast({
    text: w().common.assistantHoldsVram,
    action: { label: w().common.fromMemory, run: unloadHelper },
    ttl: UNTIL_SETTLED_MS,
  });
}

/**
 * The toast of a frame whose working room no wait will free (`waitingFor.room.note` `no-fit`): other programs or the model itself
 * hold the VRAM, so it says the way out at once, with «Памʼять», which opens the window where the model's place is set. It lives as
 * long as the spell of waiting; the caller closes it with `dismissToast` when the spell ends. Answers the toast's id.
 */
export function showNoFitToast(): number {
  return showToast({
    text: words().offer.frameNoFit,
    action: {
      label: words().offer.window,
      run: () => {
        useMemoryWindowStore().show();
      },
    },
    ttl: UNTIL_SETTLED_MS,
  });
}

/** The act of an offer's button: `memory.load` for the parts; the answer's lack of room is the toast's own to word, other refusals are plain toasts. */
function loadActOf(
  client: StudioClient,
): (keys: readonly MemoryPartKey[]) => Promise<MemoryActResult | null> {
  return (keys) =>
    client.memory.load({ targets: partTargets(keys) }).then(
      (result) => {
        useMemoryWindowStore().noteAct();
        toastUnlessRoom(result);
        return result;
      },
      () => {
        showToast({ text: actFailed(), failed: true });
        return null;
      },
    );
}

/** The hooks of an offer toast on `client`: its button loads through `memory.load`, «Памʼять» opens the window. */
function hooksOf(client: StudioClient): OfferHooks {
  return {
    act: loadActOf(client),
    onNone: () => {
      useMemoryWindowStore().show();
    },
  };
}

/**
 * What a submit that waited for its model answers (`waitingFor` of `generate.submit`, `postprocess.run`, a resubmit) turns into:
 * the offer toast, whose button loads the missing parts through `memory.load`, or opens the memory window when no room is left.
 * Nothing when the submit did not wait. The contract's `offer` is read once here: any offer but `none` can load.
 */
export function offerWaiting(
  waiting: { keys: readonly MemoryPartKey[]; offer: 'vram' | 'ram' | 'none' } | undefined,
  client: StudioClient,
): void {
  if (waiting === undefined) {
    return;
  }
  // the studio's offer, and the reading's verdict: no part with room makes the toast «Памʼять» from the start
  const canLoad = waiting.offer !== 'none' && roomFor(waiting.keys);
  showOfferToast({ keys: waiting.keys, canLoad }, hooksOf(client));
}
