import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where claims live by default: `.cache/test-ports` of the main checkout, one folder for every worktree and every gate on
 * the machine (a test's own temp folder is per tree, so claims there would never meet). Bounded by the ranges; a claim file
 * is deleted by its release, or taken over once its process is gone.
 */
const CLAIM_DIR = ((): string => {
  const tree = fileURLToPath(new URL('../../..', import.meta.url));
  const parent = dirname(tree);
  const linked = basename(parent) === 'wt' && basename(dirname(parent)) === '.cache';
  return join(linked ? dirname(dirname(parent)) : tree, '.cache', 'test-ports');
})();

/** The first and last port a test studio may take (the 93xx range kept for tests). */
const TEST_PORT_FIRST = 9300;
/** The last port of the default range. */
const TEST_PORT_LAST = 9399;

/**
 * The ports `fetch` refuses to connect to ("bad port", the fetch standard's blocked list): a server there is up and
 * answers nothing to a test's own client. 10080 sits inside the fake machine's range and 6000 near the others, so a
 * claim skips them whatever range it is given.
 */
const FETCH_BLOCKED_PORTS: ReadonlySet<number> = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
  103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465,
  512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993,
  995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);

/** A port a test process holds for itself until {@link ClaimedPort.release}. */
export interface ClaimedPort {
  readonly port: number;
  /** Gives the port back: deletes this claim's file. Safe to call twice. */
  readonly release: () => void;
}

/** Several ports a test process holds until {@link ClaimedPorts.release}. */
export interface ClaimedPorts {
  /** Distinct ports, all inside the range. */
  readonly ports: readonly number[];
  /** Gives every port back: deletes the claim files. Safe to call twice. */
  readonly release: () => void;
}

/** A span of ports to choose from. */
export interface PortRange {
  readonly first: number;
  readonly last: number;
}

/** Whether a process with this PID exists. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** Whether `port` can be bound on loopback right now. */
const bindable = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => {
      resolve(false);
    });
    server.listen(port, '127.0.0.1', () => {
      server.close(() => {
        resolve(true);
      });
    });
  });

/** Creates the claim file exclusively; false when it exists already. */
const create = (file: string): boolean => {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, String(process.pid), { flag: 'wx' });
    return true;
  } catch (error) {
    // EPERM / EACCES: Windows refuses to open a file whose deletion is pending (another run is releasing that very port).
    if (['EEXIST', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? ''))
      return false;
    throw error;
  }
};

/** The PID a claim file names; undefined while it is empty (being written) or gone. */
const ownerOf = (file: string): number | undefined => {
  try {
    const pid = Number(readFileSync(file, 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
};

/** Moves `file` aside; the PID it named at that moment, or undefined when the rename lost the race. */
const moveAside = (file: string, stale: string): number | undefined => {
  try {
    renameSync(file, stale);
  } catch {
    return undefined;
  }
  return ownerOf(stale);
};

/** Puts a claim moved by mistake back when the slot is still free, then drops the moved copy. */
const restore = (stale: string, file: string, wanted: boolean): void => {
  try {
    if (wanted) linkSync(stale, file);
  } catch {
    // The slot is taken again; the claim is lost, which costs only a retry of its test.
  }
  rmSync(stale, { force: true });
};

/**
 * Takes the claim on `file`; false when another live process holds it. A dead one's is taken over:
 * the file is first renamed away (only one of several runs finding the same dead claim wins the
 * rename), then created anew. A rename that caught a live owner's fresh claim instead is undone.
 */
const takeClaim = (file: string): boolean => {
  if (create(file)) return true;
  const owner = ownerOf(file);
  if (owner === undefined || alive(owner)) return false;
  const stale = `${file}.${String(process.pid)}.stale`;
  const moved = moveAside(file, stale);
  if (moved !== owner) {
    // Another run took over between our read and our rename: put its claim back if the slot is free.
    restore(stale, file, moved !== undefined);
    return false;
  }
  rmSync(stale, { force: true });
  return create(file);
};

/**
 * Claims `count` free ports of a range for one test file or one fake machine. Probing a port and
 * closing it again does not keep it: the server binds it seconds later (the launcher, PowerShell
 * and a Node start in between), and under load another test run, another agent's gate included,
 * can probe the same port in that window, find it free and start its own server there. The studio
 * of one then answers for the other (an attach of a foreign data dir, `port-held`, a `down` that
 * stops the wrong server). Port 0 has the same gap: the ephemeral range is the one every outgoing
 * connection draws from. A claim is a file `onart-test-port-<port>` in `dir` created exclusively
 * with the claimant's PID, so concurrent runs on the same machine never take the same port; a
 * claim of a dead process is taken over, so a crashed run never exhausts the range. Each port is
 * also bound once to be sure that no program outside the tests holds it. Starts from a random
 * port so runs rarely meet. A port `fetch` refuses ({@link FETCH_BLOCKED_PORTS}) is never handed out.
 *
 * @param count how many distinct ports.
 * @param range the ports to choose from; the default is the 93xx test range. This helper's own
 * tests pass another range so that they never bind a port a studio test is about to claim.
 * @param dir where the claim files live: one folder for the whole machine by default (see CLAIM_DIR); tests pass their own.
 * @throws when the range does not hold `count` claimable ports; what was taken is given back.
 */
export const claimTestPorts = async (
  count: number,
  range: PortRange = { first: TEST_PORT_FIRST, last: TEST_PORT_LAST },
  dir: string = CLAIM_DIR,
): Promise<ClaimedPorts> => {
  const size = range.last - range.first + 1;
  const start = Math.floor(Math.random() * size);
  const taken = new Map<number, string>();
  const release = (): void => {
    for (const file of taken.values()) rmSync(file, { force: true });
    taken.clear();
  };
  for (let step = 0; step < size && taken.size < count; step += 1) {
    const port = range.first + ((start + step) % size);
    if (FETCH_BLOCKED_PORTS.has(port)) continue;
    const file = join(dir, `onart-test-port-${String(port)}`);
    if (!takeClaim(file)) continue;
    if (await bindable(port)) taken.set(port, file);
    else rmSync(file, { force: true });
  }
  const ports = [...taken.keys()];
  if (ports.length < count) {
    release();
    throw new Error(
      `no ${String(count)} free ports in ${String(range.first)}-${String(range.last)}`,
    );
  }
  return { ports, release };
};

/** Claims one free port: {@link claimTestPorts} with a count of one. @throws when every port of the range is claimed or held. */
export const claimTestPort = async (
  range: PortRange = { first: TEST_PORT_FIRST, last: TEST_PORT_LAST },
  dir: string = CLAIM_DIR,
): Promise<ClaimedPort> => {
  const { ports, release } = await claimTestPorts(1, range, dir);
  return { port: ports[0] ?? 0, release };
};
