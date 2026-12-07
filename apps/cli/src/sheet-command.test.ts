import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const TURN = 'trn_0123456789';
const PNG = Buffer.from('PNG-bytes');
const SHEET = { png: PNG.toString('base64'), width: 64, height: 36, frames: 2 };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cli-sheet-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const studio = () => fakeStudio(studioRoutes({ '/rpc/turns/sheet': () => SHEET }));

describe('onart sheet', () => {
  it('writes the PNG at --out and answers its path and size, never the bytes', async () => {
    const url = await studio();
    const out = join(dir, 'sheet.png');

    const { exitCode, json } = await gen(['sheet', TURN, '--out', out], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ path: { win: out }, width: 64, height: 36, frames: 2 });
    expect(json).not.toHaveProperty('png');
    expect(readFileSync(out).equals(PNG)).toBe(true);
    expect(inputsOf('/rpc/turns/sheet')).toEqual([{ id: TURN }]);
  });

  it('asks turns.sheet for the frames named, in the order named', async () => {
    const url = await studio();

    const { exitCode } = await gen(
      ['sheet', 'frm_0000000002', 'frm_0000000001', '--out', join(dir, 'a.png')],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/turns/sheet')).toEqual([
      { frameIds: ['frm_0000000002', 'frm_0000000001'] },
    ]);
  });

  it('refuses a missing --out, a place under the data folder and a folder that is not there, before any call', async () => {
    const url = await studio();
    const data = join(dir, 'data');
    const inData = join(data, 'cache', 'sheet.png');
    writeFileSync(join(dir, 'file.txt'), 'x');

    const none = await gen(['sheet', TURN], { ONART_URL: url });
    const under = await gen(['sheet', TURN, '--out', inData], { ONART_URL: url }, undefined, {
      dataDir: data,
    });
    const lost = await gen(['sheet', TURN, '--out', join(dir, 'nope', 'a.png')], {
      ONART_URL: url,
    });

    for (const refused of [none, under, lost]) {
      expect(refused.exitCode).toBe(1);
      expect(refused.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(existsSync(inData)).toBe(false);
    expect(inputsOf('/rpc/turns/sheet')).toEqual([]);
  });

  it('refuses a place that reaches the data folder through a junction', async () => {
    const url = await studio();
    const data = join(dir, 'data');
    mkdirSync(join(data, 'projects'), { recursive: true });
    const link = join(dir, 'mine');
    symlinkSync(join(data, 'projects'), link, 'junction');

    const through = await gen(
      ['sheet', TURN, '--out', join(link, 'sheet.png')],
      { ONART_URL: url },
      undefined,
      {
        dataDir: data,
      },
    );

    expect(through.exitCode).toBe(1);
    expect(through.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(existsSync(join(data, 'projects', 'sheet.png'))).toBe(false);
    expect(inputsOf('/rpc/turns/sheet')).toEqual([]);
  });

  it('refuses what is not a turn id or frame ids, and ends an unknown turn with exit 1', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/turns/sheet': () => appError('NOT_FOUND', 404, `No turn ${TURN}`) }),
    );
    const out = join(dir, 'a.png');

    const bad = await gen(['sheet', TURN, 'frm_0123456789', '--out', out], { ONART_URL: url });
    expect(bad.exitCode).toBe(1);
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(seen).toHaveLength(0);

    const unknown = await gen(['sheet', TURN, '--out', out], { ONART_URL: url });
    expect(unknown.exitCode).toBe(1);
    expect(unknown.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(existsSync(out)).toBe(false);
  });
});
