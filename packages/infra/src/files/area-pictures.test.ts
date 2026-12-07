import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeAreaPictures } from './area-pictures.ts';

import type { AreaPictures } from '@onart/core';

const DAY_MS = 86_400_000;
const START = Date.parse('2026-12-01T12:00:00.000Z');
const FRAME_A = 'frm_aaaaaaaaaa';
const FRAME_B = 'frm_bbbbbbbbbb';
const FRAME_C = 'frm_cccccccccc';
const JOB = 'job_aaaaaaaaaa';

let dir: string;
let now: number;
const clock = { now: () => new Date(now) };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-area-pictures-'));
  now = START;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** Two temporary pictures of a detail area, as the engine leaves them. */
const temporary = (): Parameters<AreaPictures['keep']>[2] =>
  (['crop', 'redraw'] as const).map((role) => {
    const from = join(dir, `${role}.png`);
    writeFileSync(from, role);
    return { pass: 'detail', area: 1, role, box: { x: 4, y: 5, width: 60, height: 70 }, from };
  });

describe('the area pictures a development studio keeps', () => {
  it('copies the pictures under the frame id with an index, and lists them in order with their boxes', async () => {
    const root = join(dir, 'debug', 'areas');
    const store = makeAreaPictures({ root, clock });
    await store.keep(FRAME_A, JOB, temporary());

    const kept = await store.list(FRAME_A);
    expect(kept.jobId).toBe(JOB);
    expect(kept.pictures.map(({ path, role, box }) => [path, role, box])).toEqual([
      [join(root, FRAME_A, 'detail-1-crop.png'), 'crop', { x: 4, y: 5, width: 60, height: 70 }],
      [join(root, FRAME_A, 'detail-1-redraw.png'), 'redraw', { x: 4, y: 5, width: 60, height: 70 }],
    ]);
    expect(readFileSync(join(root, FRAME_A, 'detail-1-redraw.png'), 'utf8')).toBe('redraw');
    expect(await store.list(FRAME_B)).toEqual({ pictures: [] });
  });

  it('removes a folder whose index is eight days old at the next sweep and keeps a one-day-old one', async () => {
    const root = join(dir, 'debug', 'areas');
    const store = makeAreaPictures({ root, clock });
    await store.keep(FRAME_A, JOB, temporary());
    now = START + 7 * DAY_MS;
    await store.keep(FRAME_B, JOB, temporary());
    now = START + 8 * DAY_MS;
    await store.keep(FRAME_C, JOB, temporary());

    expect(existsSync(join(root, FRAME_A))).toBe(false);
    expect(existsSync(join(root, FRAME_B))).toBe(true);
    expect(existsSync(join(root, FRAME_C))).toBe(true);

    // a studio made later sweeps as it opens, and touches nothing but the folders of the store
    writeFileSync(join(dir, 'debug', 'other.txt'), 'not ours');
    now = START + 20 * DAY_MS;
    const later = makeAreaPictures({ root, clock });
    expect(await later.list(FRAME_B)).toEqual({ pictures: [] });
    expect(existsSync(join(root, FRAME_B))).toBe(false);
    expect(existsSync(join(dir, 'debug', 'other.txt'))).toBe(true);
  });
});
