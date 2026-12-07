import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEVICE_SESSION_DAYS } from '@onart/contracts';
import { writeAtomic } from '@onart/infra';
import { z } from 'zod';

import { tokenId } from './access-password.ts';

import type { Clock } from '@onart/core';
import type { Logger } from 'pino';

/** The devices the password let in: one row per device, the token only as its hash. */
const SessionFileSchema = z.object({
  version: z.literal(1),
  devices: z.array(
    z.object({
      /** SHA-256 of the device token. */
      id: z.string(),
      /** The fingerprint of the password hash the device entered (`fingerprintOf`). */
      bound: z.string(),
      created: z.number(),
      lastSeen: z.number(),
    }),
  ),
});
type SessionRow = z.infer<typeof SessionFileSchema>['devices'][number];

/** The most devices remembered at once; the least recently seen goes first. */
const MAX_DEVICES = 50;

/** `lastSeen` is written to the file at most this often (the file is not rewritten for every request). */
const SEEN_FLUSH_MS = 60 * 60 * 1000;

const LIFETIME_MS = DEVICE_SESSION_DAYS * 24 * 60 * 60 * 1000;

/** The remembered devices: what the access gate asks, and what the unlock call adds to. */
export interface DeviceSessions {
  /**
   * Whether `token` belongs to a device that entered the password `fingerprint` stands for, less than the session's life ago.
   * A match refreshes the device's last-seen time. A device that entered an older password never matches.
   */
  check: (token: string | undefined, fingerprint: string) => boolean;
  /** Remembers a device (by the hash of its token) under the current password's fingerprint; resolves once the file is written. */
  add: (token: string, fingerprint: string) => Promise<void>;
  /** How many devices are remembered (all passwords, expired ones not yet swept). */
  count: () => number;
  /**
   * Resolves once every write asked so far is on disk. A `check` writes the last-seen time in the background: the studio's stop
   * waits for it before its log closes, or a late write logs to a closed log and recreates a removed data folder.
   */
  settled: () => Promise<void>;
}

/** What {@link openDeviceSessions} needs. */
export interface DeviceSessionsDeps {
  /** The studio's data folder: the sessions live in `devices.json` there. */
  dataDir: string;
  clock: Clock;
  log: Logger;
}

/** Reads the file; a missing or damaged one is an empty list (everyone enters the password again). */
const load = (file: string, log: Logger): SessionRow[] => {
  if (!existsSync(file)) {
    return [];
  }
  try {
    const parsed = SessionFileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data.devices : [];
  } catch (error) {
    log.warn(
      { err: error },
      'devices.json is unreadable; every device will be asked for the password',
    );
    return [];
  }
};

/**
 * The device sessions: `<data-dir>/devices.json`, loaded at start and kept in memory, rewritten
 * atomically when a device is added and, at most hourly, when a device is seen again. Only the SHA-256 of each token is
 * stored, with when the device came and when it was last seen. A device is valid for `DEVICE_SESSION_DAYS` from the day
 * it entered the password, and only under the password it entered (`bound`): a new password signs every device out.
 */
export const openDeviceSessions = ({ dataDir, clock, log }: DeviceSessionsDeps): DeviceSessions => {
  const file = join(dataDir, 'devices.json');
  const rows = new Map<string, SessionRow>(load(file, log).map((row) => [row.id, row]));
  let written = clock.now().getTime();
  let queue: Promise<void> = Promise.resolve();

  const write = (): Promise<void> => {
    queue = queue.then(async () => {
      try {
        await writeAtomic(file, JSON.stringify({ version: 1, devices: [...rows.values()] }));
      } catch (error) {
        log.warn({ err: error }, 'devices.json was not written');
      }
    });
    return queue;
  };

  const sweep = (now: number, fingerprint: string): void => {
    for (const [id, row] of rows) {
      if (now - row.created >= LIFETIME_MS || row.bound !== fingerprint) {
        rows.delete(id);
      }
    }
  };

  /** Keeps the `MAX_DEVICES` most recently seen. */
  const trim = (): void => {
    for (const row of [...rows.values()]
      .sort((a, b) => b.lastSeen - a.lastSeen)
      .slice(MAX_DEVICES)) {
      rows.delete(row.id);
    }
  };

  return {
    check: (token, fingerprint) => {
      if (token === undefined || token === '') {
        return false;
      }
      const row = rows.get(tokenId(token));
      const now = clock.now().getTime();
      if (row?.bound !== fingerprint || now - row.created >= LIFETIME_MS) {
        return false;
      }
      row.lastSeen = now;
      if (now - written >= SEEN_FLUSH_MS) {
        written = now;
        void write();
      }
      return true;
    },
    add: (token, fingerprint) => {
      const now = clock.now().getTime();
      // devices of an older password can never match again: they go with the next write
      sweep(now, fingerprint);
      rows.set(tokenId(token), {
        id: tokenId(token),
        bound: fingerprint,
        created: now,
        lastSeen: now,
      });
      trim();
      written = now;
      return write();
    },
    count: () => rows.size,
    settled: () => queue,
  };
};
