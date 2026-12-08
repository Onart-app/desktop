/**
 * A report written for another device is served for as long as its life lasts, however often it is read, and its file goes when
 * that life ends: the life runs on a fake clock, the file is on disk.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { Hono } from 'hono';
import pino from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { errorResponse, toAppError } from './http/errors.ts';
import { reportFileHandler } from './http/report-file.ts';
import { makeReportDownloads, REPORT_DOWNLOAD_TTL_MS } from './report.ts';

let base: string;
beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'report-download-'));
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/** A report kept under an id, and a request to its route as the PC's own (loopback) peer. */
const served = () => {
  const folder = join(base, 'one');
  const file = join(folder, 'Onart-report-2026-01-01-0000.zip');
  mkdirSync(folder);
  writeFileSync(file, 'zip bytes');
  const downloads = makeReportDownloads(pino({ level: 'silent' }));
  downloads.keep('id1', file);
  const app = new Hono();
  app.get('/report/:id', reportFileHandler({ find: downloads.find }));
  app.onError((error) => errorResponse(toAppError(error)));
  const ask = (id: string, method = 'GET') =>
    app.request(
      `http://localhost/report/${id}`,
      { method, headers: { host: 'localhost' } },
      { incoming: { socket: { remoteAddress: '127.0.0.1' } } },
    );
  return { folder, ask };
};

describe('a report served as a download', () => {
  it('serves the same bytes to every read in its life, and a HEAD takes nothing', async () => {
    const { folder, ask } = served();

    const first = await ask('id1');
    const head = await ask('id1', 'HEAD');
    await vi.advanceTimersByTimeAsync(REPORT_DOWNLOAD_TTL_MS - 1);
    const second = await ask('id1');

    expect(first.status).toBe(200);
    expect(head.status).toBe(200);
    expect(Buffer.from(await first.arrayBuffer())).toEqual(Buffer.from('zip bytes'));
    expect(Buffer.from(await second.arrayBuffer())).toEqual(Buffer.from('zip bytes'));
    expect(existsSync(folder)).toBe(true);
  });

  it('removes the file when its life ends and answers not found after', async () => {
    const { folder, ask } = served();

    await vi.advanceTimersByTimeAsync(REPORT_DOWNLOAD_TTL_MS);
    vi.useRealTimers();
    await waitFor(() => !existsSync(folder), 'the report folder is removed');

    expect((await ask('id1')).status).toBe(404);
  });
});
