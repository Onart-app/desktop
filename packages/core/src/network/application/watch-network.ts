import { sameNetwork, withKnown } from '../domain/network-record.ts';

import type { NetworkNotice } from '@onart/contracts';
import type { Clock, Timers } from '../../system/index.ts';
import type { NetworkIdentity, NetworkRecord } from '../domain/network-record.ts';
import type { NetworkProbe, NetworkRecordStore } from './ports.ts';

/** How often the watch looks at the PC's addresses; the network itself is read only when they changed. */
export const NETWORK_CHECK_MS = 15_000;

/**
 * How many reads in a row may find no network at the same addresses before the network counts as one nobody knows (and the
 * watch stops asking until the addresses change).
 */
export const EMPTY_LOOKS = 4;

/**
 * How often the network is read again in full while access is on with no password, whatever the addresses say: a network with
 * the same subnet and address as home (a café's) shows no change in them.
 */
export const NETWORK_REREAD_MS = 300_000;

/** How many reads in a row may fail before the network counts as one nobody knows. */
const UNREAD_LOOKS = 2;

/** What {@link makeNetworkWatch} needs. */
export interface NetworkWatchDeps {
  readonly probe: NetworkProbe;
  readonly store: NetworkRecordStore;
  readonly clock: Clock;
  readonly timers: Timers;
  /** A cheap fingerprint of the PC's addresses: when it changes the PC may be on another network. */
  readonly signature: () => string;
  /** Access from other devices as it stands now, and whether a password guards it. */
  readonly access: () => { readonly on: boolean; readonly guarded: boolean };
  /** Turns access off through the one write path of the settings. */
  readonly closeAccess: () => Promise<void>;
  /** The notice appeared or ended: clients should read the network's state again. */
  readonly onChange: () => void;
  /** A read or a write that failed; the watch carries on and tries again. */
  readonly onError: (error: unknown) => void;
}

/** The watch over the network access is open on. */
export interface NetworkWatch {
  /** Why access was closed by itself, until access is turned on again. */
  notice(): NetworkNotice | undefined;
  /** Reads the record, judges the network once (before the door opens) and starts looking for a change. */
  start(): Promise<void>;
  /**
   * Whether the network door is to stay shut for now: access is on with no password and no read has concluded yet. The watch
   * tells `onChange` once one does.
   */
  held(): boolean;
  /** Access was turned on: the network the PC is on is known from now on and the notice ends. */
  accessOn(): Promise<void>;
  /** Stops looking and waits for the check that runs. */
  stop(): Promise<void>;
}

/** A network the probe could not read: not the same as no network. */
const UNREAD = Symbol('unread');

/** A network that counts as one nobody knows because it could not be told (a read that failed twice in a row, none found at boot). */
const UNTOLD = Symbol('untold');

/** What the watch carries between looks. */
interface WatchState {
  notice: NetworkNotice | undefined;
  /** The addresses' fingerprint at the last successful read; undefined asks for a new read at the next look. */
  judgedAt: string | undefined;
  /** When the network was last read (ms): the full read again falls due {@link NETWORK_REREAD_MS} later. */
  readAt: number;
  /** The reads in a row, at any addresses, that found no network since one did: bounded by {@link EMPTY_LOOKS}. */
  empty: number;
  /** The reads in a row that failed since one did not: bounded by {@link UNREAD_LOOKS}. */
  unread: number;
  /**
   * The boot read reached no conclusion with access on and no password: the door stays shut until a read concludes (known: it
   * opens; unknown or unread past its bounds: access goes off).
   */
  pending: boolean;
  /**
   * Access was turned on while the network could not be read: the first network the looks read becomes known, whichever it is
   * (the user's own act), and the looks that read none close access ({@link told}).
   */
  learning: boolean;
  /** How many times access was turned on: a check that saw it turned on while it read leaves access to that act. */
  accessTurns: number;
}

/** The record as stored: `undefined` when none was ever kept; a store that fails reads as an empty record, and the watch carries on. */
const readStored = (deps: NetworkWatchDeps): Promise<NetworkRecord | undefined> =>
  deps.store.read().catch((error: unknown) => {
    deps.onError(error);
    return { known: [] };
  });

/** The record as stored, an empty one when none was kept. */
const readRecord = async (deps: NetworkWatchDeps): Promise<NetworkRecord> =>
  (await readStored(deps)) ?? { known: [] };

/** The network the PC is on, nothing when it is on none, {@link UNREAD} when the probe failed. */
const identify = async (
  deps: NetworkWatchDeps,
): Promise<NetworkIdentity | undefined | typeof UNREAD> => {
  try {
    return await deps.probe.identify();
  } catch (error) {
    deps.onError(error);
    return UNREAD;
  }
};

/** Writes the record; a failed write is reported and the watch carries on with what it holds. */
const persist = (deps: NetworkWatchDeps, record: NetworkRecord): Promise<void> =>
  deps.store.write(record).catch((error: unknown) => {
    deps.onError(error);
  });

/** Ends the notice, if one stands, and tells the clients. */
const endNotice = async (
  deps: NetworkWatchDeps,
  state: WatchState,
  record: NetworkRecord,
): Promise<void> => {
  if (state.notice !== undefined) {
    state.notice = undefined;
    await persist(deps, { known: record.known });
    deps.onChange();
  }
};

/**
 * What `judgedAt` becomes after the probe answered no network: the gateway may only be missing from the neighbour table yet, so
 * the next look reads again, for {@link EMPTY_LOOKS} reads in a row, whatever the addresses do between them; then the network
 * counts as one nobody knows ({@link told}), the count starts over, and the watch waits for the addresses to change.
 */
const undecided = (state: WatchState, fingerprint: string): string | undefined => {
  state.empty += 1;
  if (state.empty < EMPTY_LOOKS) {
    return undefined;
  }
  state.empty = 0;
  return fingerprint;
};

/**
 * What a read of the network comes to, and when the next look reads again: the network, {@link UNTOLD} when it counts as one
 * nobody knows (it failed to read {@link UNREAD_LOOKS} times in a row, none was found at boot, or none was found in
 * {@link EMPTY_LOOKS} reads in a row), nothing when no conclusion can be drawn yet (the next looks read again).
 */
const told = (
  state: WatchState,
  found: NetworkIdentity | undefined | typeof UNREAD,
  fingerprint: string,
  atBoot: boolean,
): NetworkIdentity | typeof UNTOLD | undefined => {
  if (found === UNREAD) {
    state.unread += 1;
    if (state.unread < UNREAD_LOOKS) {
      state.judgedAt = undefined;
      return undefined;
    }
    // concluded: the watch waits for the addresses to change (a failed close sets `judgedAt` back, see closeWithNotice)
    state.unread = 0;
    state.judgedAt = fingerprint;
    return UNTOLD;
  }
  state.unread = 0;
  if (found === undefined) {
    state.judgedAt = undecided(state, fingerprint);
    return atBoot || state.judgedAt !== undefined ? UNTOLD : undefined;
  }
  state.judgedAt = fingerprint;
  state.empty = 0;
  return found;
};

/**
 * Closes access on a network nobody knows and leaves the notice, which stands whether or not the setting could be written (the
 * caller closes the door itself then): a failed close is reported and the next look closes again.
 */
const closeWithNotice = async (
  deps: NetworkWatchDeps,
  state: WatchState,
  record: NetworkRecord,
  network: string | undefined,
): Promise<void> => {
  state.notice = {
    reason: 'unknown-network',
    ...(network === undefined ? {} : { network }),
    at: deps.clock.now().toISOString(),
  };
  await deps.closeAccess().catch((error: unknown) => {
    state.judgedAt = undefined;
    deps.onError(error);
  });
  await persist(deps, { known: record.known, notice: state.notice });
  deps.onChange();
};

/**
 * Judges a network the watch has, `guarded` when a password guards access: a known one stays, an unknown one is learned when
 * guarded or when the user turned access on while no network could be read ({@link WatchState.learning}), and closes access
 * otherwise.
 */
const decide = async (
  deps: NetworkWatchDeps,
  state: WatchState,
  record: NetworkRecord,
  { network, guarded }: { network: NetworkIdentity | typeof UNTOLD; guarded: boolean },
): Promise<void> => {
  const learns = guarded || state.learning;
  state.learning = false;
  if (network === UNTOLD) {
    if (!guarded) {
      await closeWithNotice(deps, state, record, undefined);
    }
  } else if (record.known.some((one) => sameNetwork(one, network))) {
    await endNotice(deps, state, record);
  } else if (learns) {
    await persist(deps, withKnown({ known: record.known }, network));
    if (state.notice !== undefined) {
      state.notice = undefined;
      deps.onChange();
    }
  } else {
    await closeWithNotice(deps, state, record, network.name);
  }
};

/**
 * A read came to a conclusion: the door no longer waits for one. After boot the door is told, so it opens
 * when the network turned out known (an unknown one has closed access by then).
 */
const concluded = (deps: NetworkWatchDeps, state: WatchState, atBoot: boolean): void => {
  const waited = state.pending;
  state.pending = false;
  if (waited && !atBoot) {
    deps.onChange();
  }
};

/**
 * Judges the network the PC is on, once. At boot, with no record kept yet (a studio from before the record, its access on), the
 * network the PC is on is recorded as known and nothing is closed. The network is also judged as unknown when it cannot be told
 * (fail closed, {@link told}); the user turning access on while this reads wins.
 */
const judge = async (deps: NetworkWatchDeps, state: WatchState, atBoot: boolean): Promise<void> => {
  if (!deps.access().on) {
    return;
  }
  const fingerprint = deps.signature();
  const turns = state.accessTurns;
  state.readAt = deps.clock.now().getTime();
  const network = told(state, await identify(deps), fingerprint, atBoot);
  const access = deps.access();
  if (network === undefined) {
    return;
  }
  if (access.on) {
    const stored = await readStored(deps);
    if (stored === undefined && (atBoot || state.pending) && network !== UNTOLD) {
      await persist(deps, withKnown({ known: [] }, network));
    } else if (state.accessTurns === turns) {
      await decide(deps, state, stored ?? { known: [] }, { network, guarded: access.guarded });
    }
  }
  concluded(deps, state, atBoot);
};

/** {@link judge}, with a failure reported and the next look made to read again. */
const judgeSafely = (deps: NetworkWatchDeps, state: WatchState, atBoot = false): Promise<void> =>
  judge(deps, state, atBoot).catch((error: unknown) => {
    state.judgedAt = undefined;
    deps.onError(error);
  });

/**
 * Access was turned on: the network the PC is on becomes known, and a standing notice ends. A network that cannot be read now
 * is learned by the next looks, within their bounds ({@link WatchState.learning}); this read is the first of them.
 */
const learnNetwork = async (deps: NetworkWatchDeps, state: WatchState): Promise<void> => {
  const found = await identify(deps);
  const record = await readRecord(deps);
  const read = found !== UNREAD && found !== undefined;
  const fingerprint = deps.signature();
  state.unread = found === UNREAD ? 1 : 0;
  state.empty = found === undefined ? 1 : 0;
  state.pending = false;
  state.learning = !read;
  state.readAt = deps.clock.now().getTime();
  state.judgedAt = read ? fingerprint : undefined;
  // written even when the network could not be read: a record now exists, so a later start never seeds another network
  await persist(deps, read ? withKnown({ known: record.known }, found) : { known: record.known });
  if (state.notice !== undefined) {
    state.notice = undefined;
    deps.onChange();
  }
};

/**
 * Keeps access from other devices off on a network the studio was not used on (a network is known by its profile's name and
 * its gateway's address, once access was on there). With access on and no password, an unknown network closes access and
 * leaves a notice; with a password the network becomes known and access stays on. Nothing is judged while access is off. The
 * watch looks at the PC's addresses every {@link NETWORK_CHECK_MS} and reads the network when they changed, and, with no
 * password, in full every {@link NETWORK_REREAD_MS}. It fails closed, at boot and after: a network that is not found at boot, is
 * not found in {@link EMPTY_LOOKS} reads in a row or cannot be read {@link UNREAD_LOOKS} times in a row counts as unknown; a
 * single failed read is tried again at the next look. Access turned on while a check reads the network wins over that check:
 * the network becomes known. Access turned on while no network can be read learns the first network the looks that follow
 * read, within those same bounds, else the rule above closes it.
 */
export const makeNetworkWatch = (deps: NetworkWatchDeps): NetworkWatch => {
  const state: WatchState = {
    notice: undefined,
    judgedAt: undefined,
    readAt: 0,
    empty: 0,
    unread: 0,
    pending: false,
    learning: false,
    accessTurns: 0,
  };
  let cancel: (() => void) | undefined;
  let stopped = false;
  let turn: Promise<unknown> = Promise.resolve();

  const serially = <T>(run: () => Promise<T>): Promise<T> => {
    const next = turn.then(run);
    turn = next.catch(() => undefined);
    return next;
  };

  /** Whether the network is to be read now: the addresses changed, the last read gave no answer, or (no password) the full read again is due. */
  const due = (): boolean => {
    const access = deps.access();
    return (
      access.on &&
      (state.judgedAt === undefined ||
        deps.signature() !== state.judgedAt ||
        (!access.guarded && deps.clock.now().getTime() - state.readAt >= NETWORK_REREAD_MS))
    );
  };

  const look = async (): Promise<void> => {
    if (due()) {
      await judgeSafely(deps, state);
    }
  };

  const arm = (): void => {
    if (!stopped) {
      cancel = deps.timers.after(NETWORK_CHECK_MS, () => {
        void serially(look).finally(arm);
      });
    }
  };

  return {
    notice: () => state.notice,
    held: () => state.pending,
    start: () =>
      serially(async () => {
        state.notice = (await readRecord(deps)).notice;
        const access = deps.access();
        state.pending = access.on && !access.guarded;
        await judgeSafely(deps, state, true);
        arm();
      }),
    accessOn: () => {
      state.accessTurns += 1; // at once: a check reading the network now leaves access to the user's act
      return serially(() => learnNetwork(deps, state));
    },
    stop: async () => {
      stopped = true;
      cancel?.();
      await turn;
    },
  };
};
