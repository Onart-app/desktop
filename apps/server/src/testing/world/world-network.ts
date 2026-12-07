/**
 * The network the world's PC sits on: a probe the presets point at a network, the record of the networks the studio was used on
 * (a file in the world's data dir, like the studio's own), timers and a clock that move only when a preset lets the watch look,
 * and a door that only records open and shut. Nothing here reads the real network or binds an address.
 */
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { NETWORK_CHECK_MS, NETWORK_REREAD_MS, sameNetwork, withKnown } from '@onart/core';
import { makeFakeNetworkProbe, makeFixedClock, makeManualTimers } from '@onart/core/testing';
import { makeNetworkRecordFile } from '@onart/infra';

import type { NetworkIdentity, Timers } from '@onart/core';
import type { FakeNetworkProbe } from '@onart/core/testing';
import type { NetworkGuardOverrides } from '../../lan-control.ts';
import type { PortedListener } from '../../listen.ts';

/** The network the world's PC starts on. */
export const HOME_NETWORK: NetworkIdentity = { name: 'Home', gateway: 'aa-bb-cc-dd-ee-01' };

/** A network the studio was never used on. */
export const CAFE_NETWORK: NetworkIdentity = { name: 'Cafe', gateway: 'aa-bb-cc-dd-ee-02' };

/** How long a look may take to end before the world gives up on it (ms): a watch that was stopped never ends one. */
const LOOK_LIMIT_MS = 10_000;

/** The port the world's https door says it holds. */
const WORLD_HTTPS_PORT = 9244;

/**
 * The door other devices come by in a world (the https door): it opens and shuts on request, records each move, binds nothing and
 * says it holds a port while open; held, it refuses to open as a busy port does.
 */
export interface RecordingDoor extends PortedListener {
  /** The moves it made, in order (a request that changes nothing is not a move). */
  readonly moves: readonly ('open' | 'shut')[];
  /** Another program holds the port: opening is refused until released (`false`). */
  hold(on: boolean): void;
}

/** Builds a door that is shut. */
const makeRecordingDoor = (): RecordingDoor => {
  let open = false;
  let held = false;
  const moves: ('open' | 'shut')[] = [];
  return {
    moves,
    on: () => open,
    port: () => (open ? WORLD_HTTPS_PORT : undefined),
    refresh: () => Promise.resolve(),
    hold: (on) => {
      held = on;
    },
    set: (on) => {
      if (on && held) {
        return Promise.reject(
          new AppError('CONFLICT', 'The https port is held by another program', {
            details: { port: WORLD_HTTPS_PORT },
          }),
        );
      }
      if (on !== open) {
        open = on;
        moves.push(on ? 'open' : 'shut');
      }
      return Promise.resolve();
    },
  };
};

/** Manual timers that tell when the watch arms its next look: a look has ended when it does. */
interface LookTimers extends Timers {
  advance(ms: number): void;
  pending(): number;
  /** Resolves when a timer is next set; rejects after {@link LOOK_LIMIT_MS}. */
  armed(): Promise<void>;
}

const makeLookTimers = (): LookTimers => {
  const manual = makeManualTimers();
  const waiting: (() => void)[] = [];
  return {
    after: (ms, run) => {
      const cancel = manual.after(ms, run);
      for (const resume of waiting.splice(0)) {
        resume();
      }
      return cancel;
    },
    advance: (ms) => {
      manual.advance(ms);
    },
    pending: manual.pending,
    armed: () =>
      new Promise<void>((resolve, reject) => {
        const giveUp = setTimeout(() => {
          reject(new Error('the network watch did not end its look'));
        }, LOOK_LIMIT_MS);
        giveUp.unref(); // a stopped world's process exits at once
        waiting.push(() => {
          clearTimeout(giveUp);
          resolve();
        });
      }),
  };
};

/** What a world shows of its network. */
export interface NetworkFacts {
  /** The network the PC is on: `null` when the probe answers none (no gateway), `unreadable` while a read fails. */
  readonly pc: string | null;
  /** The names of the networks the studio was used on, newest first. */
  readonly known: readonly string[];
  /** Whether the network door is open, and the moves it made. */
  readonly door: { readonly open: boolean; readonly moves: readonly string[] };
}

/** The world's network. */
export interface WorldNetwork {
  /** What `createApp` is given to read the network with. */
  readonly guard: NetworkGuardOverrides;
  /** The https door `createApp` is given in place of the real one. */
  readonly door: RecordingDoor;
  /** Puts the PC on `network` (`undefined`: it shows no gateway); a read that fails ends. */
  moveTo(network: NetworkIdentity | undefined): void;
  /** Makes reads fail (`false` ends it). */
  failing(on: boolean): void;
  /** Records `network` as one the studio was used on, or, with `known` false, forgets it. */
  record(network: NetworkIdentity, known: boolean): Promise<void>;
  /** Lets the watch look `looks` times, each as if its check and the full re-read were due, and waits for each to end. */
  look(looks: number): Promise<void>;
  /** Where the PC is, what the studio knows and what the door did. */
  facts(): Promise<NetworkFacts>;
}

/** Builds the world's network over the world's data dir: the PC starts on {@link HOME_NETWORK}, nothing recorded. */
export const makeWorldNetwork = (dataDir: string): WorldNetwork => {
  const probe: FakeNetworkProbe = makeFakeNetworkProbe(HOME_NETWORK);
  const records = makeNetworkRecordFile(join(dataDir, 'networks.json'));
  const timers = makeLookTimers();
  const clock = makeFixedClock(new Date().toISOString());
  const door = makeRecordingDoor();

  const lookOnce = async (): Promise<void> => {
    clock.set(new Date(clock.now().getTime() + NETWORK_REREAD_MS).toISOString());
    if (timers.pending() === 0) {
      await timers.armed(); // a look that began meanwhile ends first
    }
    const ended = timers.armed();
    timers.advance(NETWORK_CHECK_MS);
    await ended;
  };

  return {
    guard: { probe, records, timers, clock },
    door,
    moveTo: (network) => {
      probe.moveTo(network);
    },
    failing: (on) => {
      probe.failing(on);
    },
    record: async (network, known) => {
      const kept = (await records.read()) ?? { known: [] };
      await records.write(
        known
          ? withKnown(kept, network)
          : { ...kept, known: kept.known.filter((one) => !sameNetwork(one, network)) },
      );
    },
    look: async (looks) => {
      for (let n = 0; n < looks; n += 1) {
        await lookOnce();
      }
    },
    facts: async () => {
      const at = probe.at();
      return {
        pc: at === 'unreadable' ? at : (at?.name ?? null),
        known: ((await records.read()) ?? { known: [] }).known.map((one) => one.name),
        door: { open: door.on(), moves: [...door.moves] },
      };
    },
  };
};
