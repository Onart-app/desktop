import { isLanAddress } from './network-addresses.ts';

import type { Logger } from 'pino';

/** The name the studio answers to on the home network, before a clash makes it `onart-2`. */
const LAN_NAME_BASE = 'onart';

/** How many names are tried (`onart`, `onart-2` … `onart-9`) before the studio gives up on a name. */
const MAX_TRIES = 9;

/** How long a probe waits for someone else to claim the name, in ms (RFC 6762 §8.1 probes for 3 × 250 ms; one wait of 750 ms here). */
const PROBE_MS = 750;

/** The TTL of the answer, in seconds (RFC 6762 recommends 120 s for a host name). */
const TTL_SECONDS = 120;

/** One question of an mDNS query packet. */
export interface MdnsQuestion {
  readonly name: string;
  /** The record type asked for: `A`, `ANY`, `AAAA` … */
  readonly type: string;
}

/** One `A` record the studio gives. */
export interface MdnsAnswer {
  readonly name: string;
  readonly type: 'A';
  readonly ttl: number;
  /** The IPv4 address. */
  readonly data: string;
}

/**
 * The multicast-DNS socket the announcer uses (a port): the real one is `multicast-dns` on UDP 5353
 * (`mdns-socket.ts`), a test brings a fake that records what is sent and feeds queries in.
 */
export interface MdnsSocket {
  /** Calls `handler` for each query packet other devices send. */
  onQuery: (handler: (questions: readonly MdnsQuestion[]) => void) => void;
  /** Calls `handler` for each response packet (the answers in it); returns the call that removes the handler again. */
  onResponse: (handler: (answers: readonly MdnsAnswer[]) => void) => () => void;
  /** Sends a query for the `A` record of `name`. */
  query: (name: string) => void;
  /** Multicasts `answers` as a response; resolves once it is sent. */
  respond: (answers: readonly MdnsAnswer[]) => Promise<void>;
  /** Closes the socket. */
  destroy: () => Promise<void>;
}

/** Opens a socket; may throw when UDP 5353 cannot be used. */
export type MdnsOpener = () => MdnsSocket;

/** What `makeLanName` needs. */
export interface LanNameDeps {
  /** Opens the socket (once per `start`). */
  open: MdnsOpener;
  /** The PC's own IPv4 addresses now (read at each answer, so a new Wi-Fi address is given at once). */
  addresses: () => readonly string[];
  log: Logger;
  /** Called when the name changes or is lost AFTER `start` resolved (a later clash made the studio take the next name, or none). */
  onChange?: () => void;
  /** Waits `ms`; the real timer unless a test moves time by hand. */
  wait?: (ms: number) => Promise<void>;
}

/** The studio's mDNS name while access from other devices is on. */
export interface LanName {
  /** Opens the socket, takes a free name (a probe) and announces it; resolves with the name, or `null` when none could be taken. Never throws. */
  start: () => Promise<string | null>;
  /** Says goodbye (TTL 0) and closes the socket; idempotent. */
  stop: () => Promise<void>;
  /** The name taken now (`onart.local`), or `null` before `start`, after `stop` and when no name was free. */
  current: () => string | null;
}

const realWait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const candidate = (n: number): string =>
  `${n === 1 ? LAN_NAME_BASE : `${LAN_NAME_BASE}-${String(n)}`}.local`;

const isAddressQuestion = (question: MdnsQuestion, name: string): boolean =>
  question.name.toLowerCase() === name && ['A', 'ANY'].includes(question.type.toUpperCase());

/** Whether `answers` give `wanted` to an address that is not in `own` (a goodbye, TTL 0, is no claim). */
const clashes = (answers: readonly MdnsAnswer[], wanted: string, own: readonly string[]): boolean =>
  answers.some((a) => a.ttl > 0 && a.name.toLowerCase() === wanted && !own.includes(a.data));

/** The name's state and the steps that move it: probe, take, watch, rename, stop. One per `makeLanName`. */
class Holder {
  private socket: MdnsSocket | undefined;
  private held: string | null = null;
  // the number of the candidate held (`onart-3` is 3), where a rename goes on from
  private taken = 0;
  private probing = false;
  private renaming = false;
  private unwatch: (() => void) | undefined;

  private readonly deps: Required<LanNameDeps>;

  constructor(deps: Required<LanNameDeps>) {
    this.deps = deps;
  }

  get name(): string | null {
    return this.held;
  }

  /** The addresses the name is given with: the home network's, whatever else the PC has. */
  private lanAddresses(): string[] {
    return this.deps.addresses().filter(isLanAddress);
  }

  private answersFor(named: string, ttl: number): MdnsAnswer[] {
    return this.lanAddresses().map((data) => ({ name: named, type: 'A', ttl, data }));
  }

  /** Whether another device answers `wanted`; the listener of the probe is gone when it ends. */
  private async claimed(opened: MdnsSocket, wanted: string): Promise<boolean> {
    let clash = false;
    const off = opened.onResponse((answers) => {
      clash ||= clashes(answers, wanted, this.lanAddresses());
    });
    try {
      opened.query(wanted);
      await this.deps.wait(PROBE_MS);
    } finally {
      off();
    }
    return clash;
  }

  /** The number of the first free candidate from `from` on, or `null` when the rest are taken. */
  private async firstFree(opened: MdnsSocket, from: number): Promise<number | null> {
    for (let n = from; n <= MAX_TRIES; n += 1) {
      if (!(await this.claimed(opened, candidate(n)))) {
        return n;
      }
    }
    return null;
  }

  /** Holds candidate `n`: announces it and watches it for a later clash. */
  private async take(opened: MdnsSocket, n: number): Promise<void> {
    const wanted = candidate(n);
    this.held = wanted;
    this.taken = n;
    this.unwatch = opened.onResponse((answers) => {
      if (clashes(answers, wanted, this.lanAddresses())) {
        void this.rename(opened);
      }
    });
    await opened.respond(this.answersFor(wanted, TTL_SECONDS));
    this.deps.log.info({ name: wanted }, 'mDNS name announced');
  }

  /** Another device took the name we hold: give it up and probe on from the next candidate. */
  private async rename(opened: MdnsSocket): Promise<void> {
    const lost = this.held;
    if (this.renaming || this.socket !== opened || lost === null) {
      return;
    }
    const { log, onChange } = this.deps;
    this.renaming = true;
    this.probing = true;
    this.unwatch?.();
    this.unwatch = undefined;
    this.held = null;
    try {
      log.warn({ name: lost }, 'mDNS name taken by another device; looking for the next one');
      await opened.respond(this.answersFor(lost, 0)).catch(() => undefined);
      const next = await this.firstFree(opened, this.taken + 1);
      if (this.socket !== opened) {
        return;
      }
      this.probing = false;
      if (next === null) {
        log.warn('no free mDNS name: every onart[-N].local is taken');
        await this.stop();
      } else {
        await this.take(opened, next);
      }
    } catch (error) {
      log.warn({ err: error }, 'mDNS rename failed');
      await this.stop();
    } finally {
      this.renaming = false;
      this.probing = false;
      onChange();
    }
  }

  /** Answers the queries for the held name, never while a probe is running. */
  private answerQueries(opened: MdnsSocket): void {
    opened.onQuery((questions) => {
      const mine = this.held;
      if (this.probing || mine === null) {
        return;
      }
      if (questions.some((q) => isAddressQuestion(q, mine))) {
        void opened.respond(this.answersFor(mine, TTL_SECONDS)).catch(() => undefined);
      }
    });
  }

  async start(): Promise<string | null> {
    if (this.socket !== undefined) {
      return this.held;
    }
    try {
      const opened = this.deps.open();
      this.socket = opened;
      this.answerQueries(opened);
      this.probing = true;
      const first = await this.firstFree(opened, 1);
      this.probing = false;
      if (first === null) {
        this.deps.log.warn('no free mDNS name: every onart[-N].local is taken');
        await this.stop();
        return null;
      }
      await this.take(opened, first);
    } catch (error) {
      this.deps.log.warn({ err: error }, 'mDNS name not announced');
      await this.stop();
    }
    return this.held;
  }

  async stop(): Promise<void> {
    const opened = this.socket;
    const held = this.held;
    this.socket = undefined;
    this.held = null;
    this.unwatch?.();
    this.unwatch = undefined;
    if (opened === undefined) {
      return;
    }
    try {
      if (held !== null) {
        await opened.respond(this.answersFor(held, 0));
      }
      await opened.destroy();
    } catch (error) {
      this.deps.log.warn({ err: error }, 'mDNS goodbye failed');
    }
  }
}

/**
 * `onart.local` over multicast DNS: no hosts file, no admin rights. `start` probes for a free name
 * (`onart`, then `onart-2` … when another device already answers), announces it and from then on answers each query for that
 * name with the PC's home-network IPv4 addresses (never a Tailscale 100.x one) and only for that name. The taken name stays
 * watched: when another device later answers it with an address that is not ours, the studio says goodbye to it, probes on
 * from the next candidate by the same rule and calls `onChange`. `stop` sends the goodbye (TTL 0) and closes the socket.
 * A socket that cannot open (UDP 5353 taken or refused) is a `warn` and no name: the studio works by its address as before.
 */
export const makeLanName = ({
  open,
  addresses,
  log,
  onChange = () => undefined,
  wait = realWait,
}: LanNameDeps): LanName => {
  const holder = new Holder({ open, addresses, log, onChange, wait });
  return {
    start: () => holder.start(),
    stop: () => holder.stop(),
    current: () => holder.name,
  };
};
