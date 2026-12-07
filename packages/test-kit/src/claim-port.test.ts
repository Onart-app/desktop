import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { claimTestPort, claimTestPorts } from './claim-port.ts';

// Outside the 93xx range that studio tests claim, so these tests never bind a port a studio is about to take.
const FIRST = 9500;
const LAST = 9599;
const RANGE = { first: FIRST, last: LAST };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claim-port-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('claimTestPort', () => {
  it('hands out distinct ports in the range while the claims are held', async () => {
    const claims = await Promise.all(Array.from({ length: 12 }, () => claimTestPort(RANGE, dir)));
    try {
      const ports = claims.map((claim) => claim.port);
      expect(new Set(ports).size).toBe(ports.length);
      for (const port of ports) {
        expect(port).toBeGreaterThanOrEqual(FIRST);
        expect(port).toBeLessThanOrEqual(LAST);
      }
    } finally {
      for (const claim of claims) claim.release();
    }
  });

  it('gives a released port back, and releasing twice is harmless', async () => {
    const claim = await claimTestPort(RANGE, dir);
    const file = join(dir, `onart-test-port-${String(claim.port)}`);
    expect(existsSync(file)).toBe(true);
    claim.release();
    claim.release();
    expect(existsSync(file)).toBe(false);
  });

  it('takes over the claim of a process that is gone, and skips one of a live process', async () => {
    const first = await claimTestPort(RANGE, dir);
    first.release();
    // Every port is claimed by a live process (this one) except `free`, which a dead PID holds.
    const free = FIRST + 37;
    for (let port = FIRST; port <= LAST; port += 1) {
      const owner = port === free ? 2 ** 22 - 1 : process.pid;
      writeFileSync(join(dir, `onart-test-port-${String(port)}`), String(owner));
    }
    const claim = await claimTestPort(RANGE, dir);
    try {
      expect(claim.port).toBe(free);
    } finally {
      claim.release();
    }
  });

  it('passes over a port that some program outside the tests holds', async () => {
    const holders: ReturnType<typeof createServer>[] = [];
    // Hold a block of ports so that a random start meets them often; keep what could be bound.
    for (let port = FIRST + 60; port < FIRST + 70; port += 1) {
      const server = createServer();
      const bound = await new Promise<boolean>((resolve) => {
        server.once('error', () => {
          resolve(false);
        });
        server.listen(port, '127.0.0.1', () => {
          resolve(true);
        });
      });
      if (bound) holders.push(server);
    }
    try {
      const held = new Set(holders.map((server) => (server.address() as { port: number }).port));
      for (let round = 0; round < 20; round += 1) {
        const claim = await claimTestPort(RANGE, dir);
        expect(held.has(claim.port)).toBe(false);
        claim.release();
      }
    } finally {
      await Promise.all(
        holders.map(
          (server) =>
            new Promise<void>((resolve) => {
              server.close(() => {
                resolve();
              });
            }),
        ),
      );
    }
  });
});

describe('claimTestPorts', () => {
  it('takes several distinct ports at once and gives them all back', async () => {
    const claim = await claimTestPorts(30, RANGE, dir);
    expect(new Set(claim.ports).size).toBe(30);
    expect(readdirSync(dir)).toHaveLength(30);
    claim.release();
    claim.release();
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('gives back what it took when the range is too small', async () => {
    await expect(claimTestPorts(RANGE.last - RANGE.first + 2, RANGE, dir)).rejects.toThrow(
      /free ports/,
    );
    expect(readdirSync(dir)).toHaveLength(0);
  });
});

describe('a port fetch refuses', () => {
  it('is never handed out: a client of the tests gets "bad port" there, so a fake server on it is unreachable', async () => {
    // 6000 is on the fetch standard's blocked list; the range around it holds three ports, so two claims must be 5999 and 6001.
    const claim = await claimTestPorts(2, { first: 5999, last: 6001 }, dir);
    try {
      expect([...claim.ports].sort()).toEqual([5999, 6001]);
    } finally {
      claim.release();
    }
    await expect(claimTestPorts(3, { first: 5999, last: 6001 }, dir)).rejects.toThrow(/free ports/);
  });
});
