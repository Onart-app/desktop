/**
 * Vitest setup file of every Node project (`vitest.config.ts`): a test binds loopback only. Windows Firewall asks
 * the user once per exe path whenever a program binds a non-loopback address, and every worktree has its own
 * `node.exe`, so one such bind in a test is a window per tree. Importing this file wraps `net.Server.prototype.listen`
 * (so `http`, `https` and every server built on `net`) and `dgram.Socket.prototype.bind` (an unbound socket's first
 * `send` binds too) and throws when the address is not `127.*`, `::1` or `localhost`. A bind with no host counts: Node's
 * default is every interface. A pipe path, a file descriptor and a handle pass.
 */
import dgram from 'node:dgram';
import net from 'node:net';

/** The options object of `listen` and `bind`, as far as the guard reads it. */
interface BindOptions {
  readonly handle?: unknown;
  readonly fd?: unknown;
  readonly port?: unknown;
  readonly path?: unknown;
  readonly host?: unknown;
  readonly address?: unknown;
}

type Method = (this: unknown, ...args: unknown[]) => unknown;

const GUARDED = Symbol.for('onart.loopback-guard');

/** True for the addresses of this PC only. */
const isLoopback = (host: unknown): boolean =>
  typeof host === 'string' && /^(127\.|::1$|\[::1\]$|localhost$)/i.test(host);

const refusal = (what: string, host: unknown): Error =>
  new Error(
    `A test binds loopback only (Windows asks the user to allow node.exe at a non-loopback bind): ${what} was asked to bind ${
      typeof host === 'string' && host !== '' ? `"${host}"` : 'no host (every interface)'
    }. Bind '127.0.0.1' in the test or its fake.`,
  );

const isPlain = (value: unknown): value is BindOptions =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/**
 * The host a `listen(...)` call binds, `null` when it binds no TCP address (a pipe, a file descriptor, a handle).
 * Follows Node's own `normalizeArgs` of `net`.
 */
const listenHost = (args: readonly unknown[]): { host: unknown } | null => {
  const [first, second] = args;
  if (isPlain(first)) {
    if (first.handle !== undefined || first.fd !== undefined) return null;
    if (first.port === undefined && first.path !== undefined) return null;
    return { host: first.host };
  }
  if (typeof first === 'object' && first !== null) return null; // a handle
  if (typeof first === 'string' && !(Number(first) >= 0)) return null; // a pipe path
  return { host: typeof second === 'string' ? second : undefined };
};

/** The address a `bind(...)` call of a UDP socket binds, `null` for a file descriptor. */
const bindAddress = (args: readonly unknown[]): { address: unknown } | null => {
  const [first, second] = args;
  if (isPlain(first)) return first.fd === undefined ? { address: first.address } : null;
  return { address: typeof second === 'string' ? second : undefined };
};

const guard = (
  proto: object,
  method: string,
  what: string,
  hostOf: (args: unknown[]) => unknown,
) => {
  const original = (proto as Record<string, Method>)[method];
  if (original === undefined) throw new Error(`loopback guard: no ${method} to wrap`);
  (proto as Record<string, Method>)[method] = function guarded(this: unknown, ...args: unknown[]) {
    const bound = hostOf(args) as { host?: unknown; address?: unknown } | null;
    if (bound && !isLoopback(bound.host ?? bound.address)) {
      throw refusal(what, bound.host ?? bound.address);
    }
    return original.apply(this, args);
  };
};

if (!(GUARDED in net.Server.prototype)) {
  guard(net.Server.prototype, 'listen', 'a server', listenHost);
  guard(dgram.Socket.prototype, 'bind', 'a UDP socket', bindAddress);
  Object.defineProperty(net.Server.prototype, GUARDED, { value: true });
}
