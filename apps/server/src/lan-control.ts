import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { makeNetworkWatch } from '@onart/core';
import {
  makeNetworkRecordFile,
  makeWindowsNetworkProbe,
  systemClock,
  systemTimers,
} from '@onart/infra';

import { makeLanName } from './lan-name.ts';
import { httpsDoor, keepHttps, openTls } from './https-door.ts';
import { makeLanListener, moveListener } from './listen.ts';
import { guardingHash } from './settings-access.ts';

import type { Server } from 'node:http';
import type { StudioConfig } from './config.ts';
import type { NetworkNotice } from '@onart/contracts';
import type {
  Clock,
  EventBus,
  NetworkProbe,
  NetworkRecordStore,
  NetworkWatch,
  Timers,
} from '@onart/core';
import type { Logger } from 'pino';
import type { LanName, MdnsOpener } from './lan-name.ts';
import type { LanTls } from './https-door.ts';
import type { LanListener, PortedListener } from './listen.ts';
import type { SettingsStore } from './settings.ts';

/** The studio's mDNS name: started in the background, so the studio opens at once; `stop` waits for the start, then says goodbye (first, so a device that cached `onart.local` forgets it as the studio stops). */
export const keepLanName = (options: { mdns?: MdnsOpener | undefined }) => {
  let name: LanName | undefined;
  let naming: Promise<unknown> = Promise.resolve();
  return {
    current: (): string | null => name?.current() ?? null,
    /** Announces the name through `open`; nothing without one (access off, or a studio that brings no socket), and nothing again while one is held. */
    begin: (
      lan: boolean,
      settings: Pick<SettingsStore, 'announce' | 'refreshAddresses'>,
      log: Logger,
    ): void => {
      const open = lan ? options.mdns : undefined;
      if (open !== undefined && name === undefined) {
        const changed = settings.announce;
        const lanName = makeLanName({
          open,
          addresses: settings.refreshAddresses,
          log: log.child({ module: 'mdns' }),
          onChange: changed,
        });
        name = lanName;
        // the name is taken ~1 s after the start: tell the clients (`networkInForce.nameUrl`) once it is
        naming = lanName.start().then(changed);
      }
    },
    stop: async (): Promise<void> => {
      await naming;
      await name?.stop();
      name = undefined;
    },
  };
};

/**
 * What tells one network from another (the user's call: the profile's name and the gateway's address, once access was on
 * there). Absent, nothing is read and no network is ever judged: only `main.ts` without `--port` brings the real ones, so a test
 * or an agent's studio never runs PowerShell for it.
 */
export interface NetworkGuardOverrides {
  readonly probe: NetworkProbe;
  readonly records: NetworkRecordStore;
  readonly timers: Timers;
  /** The watch's clock (the notice's time, when a full re-read falls due); the system's when absent. */
  readonly clock?: Clock | undefined;
}

/**
 * The real network reading of the user's studio (`main.ts`): Windows' profile and gateway, the record in `networks.json` of the
 * data folder, real timers. A studio with a pinned port (a test, an agent's, a world) gets none.
 */
export const productionNetwork = (
  config: Pick<StudioConfig, 'portPinned' | 'dataDir'>,
): NetworkGuardOverrides | undefined =>
  config.portPinned
    ? undefined
    : {
        probe: makeWindowsNetworkProbe(),
        records: makeNetworkRecordFile(join(config.dataDir, 'networks.json')),
        timers: systemTimers,
      };

/** What {@link lanControl} is given besides the server. */
export interface LanOptions {
  readonly mdns?: MdnsOpener | undefined;
  readonly lanHost?: string | undefined;
  readonly network?: NetworkGuardOverrides | undefined;
  /**
   * The network listener itself, in place of the real plain-http one (a test's: it only records open and shut and never binds an
   * address). The studio then follows `network.lan` although its port is pinned, and its port stays where it is: a change of
   * `network.port` is only stored.
   */
  readonly lanDoor?: LanListener | undefined;
  /**
   * The https door in place of the real one: what other devices come by (a world's: it records open and shut, binds nothing and
   * may refuse). Same stand-in rules as `lanDoor`.
   */
  readonly httpsDoor?: PortedListener | undefined;
  /**
   * The port of the https door: the config's `ports.https` unless a test names one (0 lets the OS pick). `null` is a test's seam:
   * the studio has no https door and other devices come by a plain-http listener, which no studio ever has.
   */
  readonly httpsPort?: number | null | undefined;
}

/** What {@link LanControl.begin} needs once the studio is bound and wired. */
export interface LanBegin {
  log: Logger;
  /** The port moved: the data folder's record of the running studio names the new one. */
  onPort?: ((port: number) => Promise<void>) | undefined;
  /** What tells one network from another, read from the data folder the studio serves now; the studio's own options when absent. */
  network?: NetworkGuardOverrides | undefined;
}

/** A busy port, as `settings.set` words it: the key and the reason beside the line. */
const busyPort = (error: unknown, port: number): unknown =>
  error instanceof AppError && error.code === 'CONFLICT'
    ? new AppError('CONFLICT', error.message, {
        details: { key: 'network.port', reason: 'busy', port },
        cause: error,
      })
    : error;

/**
 * Where the doors stand: the port the loopback listener holds, and the door other devices come by once `begin` has built it.
 * That door is the https door (`https` is the same object, on a port of its own); only a test's studio with no https door has a
 * plain one.
 */
interface Doors {
  port: number;
  door: LanListener | undefined;
  https: PortedListener | undefined;
}

/**
 * Moves the loopback listener to `next`, and a plain network listener with it while it is open; a port that is held changes
 * nothing. The https door keeps its own port: it is never touched. When a plain network listener cannot follow, both go back; a
 * door that cannot go back is logged, and `doors.port` names the port the loopback listener really holds.
 */
const moveDoors = async (http: Server, doors: Doors, next: number, log: Logger): Promise<void> => {
  const previous = doors.port;
  if (next === previous) {
    return;
  }
  await moveListener(http, previous, next, log).catch((error: unknown) => {
    throw busyPort(error, next);
  });
  doors.port = next;
  if (doors.https === undefined && doors.door?.on() === true) {
    await doors.door.set(false); // the devices came in by the old address: they go, and come back by the new one
    try {
      await doors.door.set(true);
    } catch (error) {
      const back = await moveListener(http, next, previous, log).then(
        () => true,
        () => false, // moveListener has logged it; the loopback listener stays where it is
      );
      doors.port = back ? previous : next;
      await doors.door.set(true).catch((reopen: unknown) => {
        log.error({ err: reopen, port: doors.port }, 'the network listener could not reopen');
      });
      throw busyPort(error, next);
    }
  }
};

/** How the watch reaches the doors: it closes the network door itself when the setting cannot be written. */
interface WatchDoors {
  /** The PC's addresses are not the ones the watch saw at its last look. */
  addressesChanged: () => void;
  /** Closes the network listener and the name now, whatever the setting says. */
  shut: () => Promise<void>;
  /** The watch's notice appeared or ended. */
  changed: () => void;
}

/** The watch over the network the PC is on, or none when the studio brings no way to read it. */
const watchNetwork = (
  network: NetworkGuardOverrides | undefined,
  settings: SettingsStore,
  log: Logger,
  doors: WatchDoors,
): NetworkWatch | undefined => {
  if (network === undefined) {
    return undefined;
  }
  // the watch reads the addresses at each look: the first one that differs from the last is told to the doors (a leaf for them)
  let seen = settings.refreshAddresses().join(',');
  return makeNetworkWatch({
    probe: network.probe,
    store: network.records,
    timers: network.timers,
    clock: network.clock ?? systemClock,
    signature: () => {
      const now = settings.refreshAddresses().join(',');
      if (now !== seen) {
        seen = now;
        doors.addressesChanged();
      }
      return now;
    },
    access: () => ({
      on: settings.config().network.lan,
      guarded: guardingHash(settings.config().access) !== undefined,
    }),
    closeAccess: () =>
      settings.set({ network: { lan: false } }).then(
        () => undefined,
        async (error: unknown) => {
          await doors.shut(); // the door closes though the setting stays on; the watch's next look writes it
          throw error;
        },
      ),
    onChange: doors.changed,
    onError: (error) => {
      log.error({ err: error }, 'network watch');
    },
  });
};

/**
 * The moves of the network door, one at a time, and what the watch may ask of it. `notice` tells whether the watch's notice
 * stands.
 */
const keepDoorTurns = (
  doors: Doors,
  tls: LanTls,
  names: ReturnType<typeof keepLanName>,
  notice: () => NetworkNotice | undefined,
) => {
  let turn: Promise<unknown> = Promise.resolve();
  // the network door was closed directly (the watch could not write `network.lan`), or held at boot, while the setting still says on
  let shut = false;
  const https = keepHttps(doors, tls);

  const switchTo = async (on: boolean, settings: SettingsStore, log: Logger): Promise<void> => {
    if (doors.https === undefined) {
      await doors.door?.set(on);
    } else {
      await https.switchHttps(on, log); // a door that cannot open serves no device: no http stands in for it
    }
    if (on && doors.door?.on() === true) {
      names.begin(true, settings, log);
    } else {
      await names.stop();
    }
  };

  /** Runs `run` after the door moves queued so far. */
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = turn.then(run);
    turn = next.catch(() => undefined); // the caller of `run` hears its failure; the next move still runs
    return next;
  };

  /** Moves the network door to `on` in its turn and tells the clients where it stands; a failure is logged. */
  const follow = (on: boolean, settings: SettingsStore, log: Logger): Promise<void> =>
    inTurn(async () => {
      await switchTo(on, settings, log).catch((error: unknown) => {
        log.error({ err: error }, 'network listener failed');
      });
      settings.announce();
    });

  /** The PC's addresses changed while access is on: the https door follows them (see `keepHttps`). */
  const addressesChanged = (settings: SettingsStore, log: Logger): Promise<void> =>
    inTurn(async () => {
      if (shut || !settings.config().network.lan) {
        return;
      }
      await https.addressesChanged(log);
      settings.announce();
    });

  return {
    switchTo,
    inTurn,
    follow,
    face: https.face,
    readRoot: https.readRoot,
    addressesChanged,
    /** Resolves once the moves queued so far are done. */
    idle: (): Promise<unknown> => turn,
    /** Keeps the network door shut though the setting says on, until the watch has a conclusion or its notice ends (boot with no conclusion yet). */
    hold: (): void => {
      shut = true;
    },
    /** Lets the door follow its setting again: nothing holds it shut. */
    release: (): void => {
      shut = false;
    },
    /** Whether the network door is kept shut while the setting still says on (the watch shut it, or holds it until a conclusion): it opens when the watch tells it may. */
    isShut: (): boolean => shut,
    /** What the watch asks of the doors: shut now, and follow the setting again once its notice has ended. */
    watchDoors: (settings: SettingsStore, log: Logger): WatchDoors => ({
      addressesChanged: () => {
        void addressesChanged(settings, log);
      },
      shut: () => {
        shut = true;
        return inTurn(() => switchTo(false, settings, log));
      },
      changed: () => {
        settings.announce();
        if (shut && notice() === undefined) {
          shut = false;
          void follow(settings.config().network.lan, settings, log);
        }
      },
    }),
  };
};

/** What `begin` builds the doors from: the studio's server and options and the state of its doors. */
interface DoorKit {
  readonly http: Server;
  readonly options: LanOptions;
  readonly tls: LanTls;
  readonly names: ReturnType<typeof keepLanName>;
  readonly doors: Doors;
  readonly turns: ReturnType<typeof keepDoorTurns>;
  /** The studio was started with `--port`: its port is given and never moves. */
  readonly pinned: boolean;
  readonly standIn: boolean;
}

/** Builds the door other devices come by over the settings of the folder the studio serves: the https door, a test's stand-in, or the plain listener. */
const buildDoors = (
  { http, options, tls, names, doors }: DoorKit,
  settings: SettingsStore,
  log: Logger,
): void => {
  if (options.httpsDoor !== undefined) {
    doors.https = options.httpsDoor;
  } else if (options.lanDoor === undefined && tls.port !== null) {
    doors.https = httpsDoor(http, tls, { host: options.lanHost, settings, names, log });
  }
  doors.door =
    doors.https ??
    options.lanDoor ??
    makeLanListener({ http, port: () => doors.port, host: options.lanHost, log });
};

/**
 * The folder the studio serves now names another port (`ports.server`) than the listener holds: the listener moves to it, as a
 * change of `network.port` moves it. A port that is held (or a studio whose port was given) leaves the listener where it is.
 */
const followPort = async (
  { http, doors, turns, pinned, standIn }: DoorKit,
  settings: SettingsStore,
  begin: LanBegin,
): Promise<void> => {
  const port = settings.config().ports.server;
  if (pinned || standIn || port === doors.port) {
    return;
  }
  await turns
    .inTurn(async () => {
      await moveDoors(http, doors, port, begin.log);
      await begin.onPort?.(port);
    })
    .catch((error: unknown) => {
      begin.log.warn(
        { err: error, port },
        'the data folder names a port that is held: the studio stays on its port',
      );
    });
};

/** Follows `network.lan` through the settings events and gives the settings the hooks that move the port and turn access on; answers the unsubscribe. */
const followSetting = (
  { http, doors, turns, standIn }: DoorKit,
  at: {
    settings: SettingsStore;
    events: EventBus;
    begin: LanBegin;
    wanted: boolean;
    live: { watch?: NetworkWatch | undefined };
  },
): (() => void) => {
  const { settings, events, begin, live } = at;
  let { wanted } = at;
  const unsubscribe = events.subscribe((event) => {
    if (event.type !== 'settings.changed' || event.data.network.lan === wanted) {
      return;
    }
    wanted = event.data.network.lan;
    void turns.follow(wanted, settings, begin.log);
  });
  settings.bindNetwork({
    port: () => doors.port,
    movePort: (next) =>
      standIn
        ? Promise.resolve() // a stand-in door: the listener stays where its caller reaches it
        : turns.inTurn(async () => {
            await moveDoors(http, doors, next, begin.log);
            await begin.onPort?.(next);
          }),
    accessOn: async () => {
      await live.watch?.accessOn();
    },
  });
  return unsubscribe;
};

/**
 * The studio's doors and what goes with them. The loopback listener always holds the studio's port and moves
 * to a new one when `network.port` changes; it answers this PC alone, over plain http. Other devices come by the https door
 * only, on a port of its own, open while `network.lan` is on; no network address answers http, and a door that cannot open
 * (a busy port, a certificate) leaves them unserved, with the reason in `https.status`. The mDNS name is announced while it is open. `held` records the port the loopback listener got at start; `begin` judges the
 * network the PC is on (access on an unknown network with no password is closed with a notice), opens the listener when the
 * setting says so — a failed https bind is said, never a failed start — and then follows `network.lan` through the
 * `settings.changed` events, one change at a time; the clients hear the listener's real state once it has moved
 * (`networkInForce.lan`). `close` stops following and closes the listener, cutting every device that came in by it.
 * A studio started with `--port` (`pinned`: its port was given) keeps to loopback and its port, and never opens the network
 * listener, unless a test names the network listener's address (`host`) or brings a stand-in door (`lanDoor`, `httpsDoor`).
 */
export const lanControl = (
  http: Server,
  options: LanOptions,
  config: Pick<StudioConfig, 'portPinned' | 'dataDir' | 'ports'>,
) => {
  const pinned = config.portPinned;
  const tls = openTls(config, options);
  const names = keepLanName(options);
  const standIn = options.lanDoor !== undefined || options.httpsDoor !== undefined;
  const follows = !pinned || options.lanHost !== undefined || standIn;
  const doors: Doors = { port: 0, door: undefined, https: undefined };
  // what `begin` started and `close` ends: the network watch and the follow of `network.lan`
  const live: { watch?: NetworkWatch | undefined; unsubscribe?: (() => void) | undefined } = {};
  const turns = keepDoorTurns(doors, tls, names, () => live.watch?.notice());
  const kit: DoorKit = { http, options, tls, names, doors, turns, pinned, standIn };

  return {
    /** The mDNS name held now, or null. */
    name: names.current,
    /** The certificates of https for other devices and the check runs the devices posted. */
    tls,
    /** What `networkInForce.lan` reads: whether the door other devices come by is open now. */
    isOpen: (): boolean => doors.door?.on() ?? false,
    /** The port the studio holds now. */
    port: (): number => doors.port,
    /** The port the https door holds now, or `undefined` while it is shut. */
    httpsPort: (): number | undefined => doors.https?.port(),
    /** Where the https door stands: the port the devices' addresses name, why it is not open, the root's fingerprint. */
    httpsFace: turns.face,
    /** Records the port the loopback listener got at start (0 asks the OS for one) and returns it. */
    held: (got: number): number => {
      doors.port = got;
      return got;
    },
    /** Why access was closed by itself, until the user turns it on again (`networkInForce.notice`). */
    notice: () => live.watch?.notice(),
    begin: async (settings: SettingsStore, events: EventBus, begin: LanBegin): Promise<void> => {
      if (!follows) {
        return;
      }
      const { log } = begin;
      buildDoors(kit, settings, log);
      await turns.readRoot();
      live.watch = watchNetwork(
        begin.network ?? options.network,
        settings,
        log,
        turns.watchDoors(settings, log),
      );
      await live.watch?.start();
      if (live.watch?.held() === true) {
        turns.hold(); // no read has concluded yet: the door opens when one finds the network known
      }
      const wanted = settings.config().network.lan;
      if (wanted && !turns.isShut()) {
        // a boot check that could not write `network.lan` off leaves the setting on: the door stays shut all the same
        await turns.switchTo(true, settings, log);
      }
      await followPort(kit, settings, begin);
      live.unsubscribe = followSetting(kit, { settings, events, begin, wanted, live });
    },
    close: async (): Promise<void> => {
      live.unsubscribe?.();
      live.unsubscribe = undefined;
      await turns.idle();
      await live.watch?.stop();
      live.watch = undefined;
      await doors.door?.set(false);
      await names.stop();
      turns.release(); // a studio that begins again (another data folder) starts with the door free to follow its setting
    },
  };
};

/** The studio's doors as `createApp` holds them. */
export type LanControl = ReturnType<typeof lanControl>;
