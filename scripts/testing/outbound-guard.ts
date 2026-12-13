/**
 * Vitest setup file of every Node project (`vitest.config.ts`), beside the loopback guard: a test never reaches the
 * network. Importing this file wraps `net.Socket.prototype.connect` (so `http`, `https`, `fetch` and every client built on
 * `net`) and the DNS lookups (`dns.lookup`, `dns.promises.lookup`) and lets loopback through (`127.*`, `::1`,
 * `localhost`), a pipe path and an IP literal's lookup (which asks nobody). Any other host throws with the host and the
 * test named; with `ONART_TEST_NETWORK=report` it is instead appended with the running test's file and name to one list
 * (`.cache/test-network/outbound.jsonl`, or the file `ONART_TEST_NETWORK_REPORT` names) and let through, to survey a run.
 * The mode is read at every call.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import dns from 'node:dns';
import net from 'node:net';
import { dirname, join } from 'node:path';

import { expect } from 'vitest';

type Method = (this: unknown, ...args: unknown[]) => unknown;

/** The guard's switch: `report` only lists an outbound host, anything else (unset included) throws at it. */
export const MODE_VARIABLE = 'ONART_TEST_NETWORK';
/** The variable that names another list file. */
const REPORT_VARIABLE = 'ONART_TEST_NETWORK_REPORT';

const GUARDED = Symbol.for('onart.outbound-guard');

/** The list of one run, under the repository's `.cache`. */
const defaultReport = (): string =>
  join(import.meta.dirname, '..', '..', '.cache', 'test-network', 'outbound.jsonl');

/** True for the addresses of this PC only. */
const isLoopback = (host: string): boolean => /^(127\.|::1$|\[::1\]$|localhost$)/i.test(host);

/** The running test's file and name, as far as vitest tells. */
const runningTest = (): { file: string; name: string } => {
  const state = expect.getState();
  return { file: state.testPath ?? '(no test file)', name: state.currentTestName ?? '(no test)' };
};

/** What a wrap takes beside its target: where it lists, and who the running test is. */
export interface OutboundOptions {
  /** The list file; defaults to the variable or the run's `.cache` folder. */
  readonly report?: string;
  /** The running test; defaults to vitest's own state. */
  readonly test?: () => { file: string; name: string };
}

/** Throws at the host, or lists it when the mode is `report`. */
const refuseOrList = (what: string, host: string, options: OutboundOptions): void => {
  const test = (options.test ?? runningTest)();
  if (process.env[MODE_VARIABLE] !== 'report') {
    throw new Error(
      `A test never reaches the network: ${what} asked for "${host}" in ${test.file} > ${test.name}. Give the test its fake (the hub fake of the test kit, a provider fake) or a loopback server.`,
    );
  }
  const list = options.report ?? process.env[REPORT_VARIABLE] ?? defaultReport();
  try {
    mkdirSync(dirname(list), { recursive: true });
    appendFileSync(list, `${JSON.stringify({ host, what, ...test })}\n`);
  } catch {
    // a list that cannot be written must not fail the test it measures
  }
};

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/**
 * The host a `connect(...)` call reaches, `null` when it reaches none (a pipe path, a bare port that means localhost).
 * Follows Node's own `normalizeArgs` of `net`, which `net.connect` hands on as one array.
 */
const connectHost = (args: readonly unknown[]): string | null => {
  const [first, second] = args;
  if (Array.isArray(first)) return connectHost(first as unknown[]);
  if (isPlain(first)) {
    if (first.path !== undefined) return null;
    return typeof first.host === 'string' && first.host !== '' ? first.host : null;
  }
  if (typeof first === 'string' && !(Number(first) >= 0)) return null; // a pipe path
  return typeof second === 'string' && second !== '' ? second : null;
};

/** Wraps `proto.connect`: a host that is not loopback is listed or refused. */
export const guardConnect = (proto: object, options: OutboundOptions = {}): void => {
  const original = (proto as Record<string, Method | undefined>).connect;
  if (original === undefined) throw new Error('outbound guard: no connect to wrap');
  (proto as Record<string, Method>).connect = function guarded(this: unknown, ...args: unknown[]) {
    const host = connectHost(args);
    if (host !== null && !isLoopback(host)) refuseOrList('a connect', host, options);
    return original.apply(this, args);
  };
};

/** Wraps `owner.lookup` (callback or promise form): a name that is not loopback and not an IP literal is listed or refused. */
export const guardLookup = (owner: object, options: OutboundOptions = {}): void => {
  const original = (owner as Record<string, Method | undefined>).lookup;
  if (original === undefined) throw new Error('outbound guard: no lookup to wrap');
  (owner as Record<string, Method>).lookup = function guarded(this: unknown, ...args: unknown[]) {
    const [host] = args;
    if (typeof host === 'string' && host !== '' && !isLoopback(host) && net.isIP(host) === 0) {
      refuseOrList('a DNS lookup', host, options);
    }
    return original.apply(this, args);
  };
};

if (!(GUARDED in net.Socket.prototype)) {
  guardConnect(net.Socket.prototype);
  guardLookup(dns);
  guardLookup(dns.promises);
  Object.defineProperty(net.Socket.prototype, GUARDED, { value: true });
}
