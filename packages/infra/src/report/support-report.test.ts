/**
 * The support report on a real data folder, a real database and the transfer's real zip: what leaves the PC holds no secret, no
 * prompt and no more than its bounds, and a write that fails leaves nothing behind.
 */
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  REPORT_LOG_BYTES,
  REPORT_MAX_BYTES,
  REPORT_VERSION,
  ReportFileSchema,
  WITHHELD_LINE,
} from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from '../sqlite/open-database.ts';
import { openArchive } from '../transfer/archive.ts';
import {
  openReportDatabase,
  previewReport,
  readReportJobs,
  writeReport,
} from './support-report.ts';

import type { ReportSources } from './support-report.ts';
import type { TransferTable } from '@onart/core';

let base: string;
let data: string;
let out: string;
beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'infra-report-'));
  data = join(base, 'data');
  out = join(base, 'out');
  mkdirSync(join(data, 'logs'), { recursive: true });
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const NOW = new Date('2026-12-08T14:32:00.000Z');
const MIB = 1024 * 1024;

/** The rows of the settings export's table the secrets come from (the server's table, cut to the sections this folder holds). */
const TABLE: TransferTable = {
  sections: {
    sourceKeys: { carry: 'secret' },
    cloud: { carry: 'settings', secrets: ['fal', 'connections', 'connectionsMade'] },
    llm: { carry: 'settings', secrets: ['apiKey', 'servers', 'serversMade', 'active'] },
    access: { carry: 'pc', why: 'the password of the door' },
    history: { carry: 'settings' },
  },
  tables: {},
};

const sources = (more: Partial<ReportSources> = {}): ReportSources => ({
  dataDir: data,
  engineHome: join(base, 'engine'),
  config: 'read',
  app: { version: '0.8.4', build: 'dev' },
  table: TABLE,
  hardware: () => Promise.resolve(null),
  llamaBuild: () => Promise.resolve(undefined),
  jobs: () => [],
  clock: { now: () => NOW },
  uninstallLog: join(base, 'temp', 'onart-uninstall-stop.txt'),
  ...more,
});

/** The entries of the one report in `out`, by name, as text. */
const entriesOf = async (): Promise<Map<string, string>> => {
  const names = readdirSync(out);
  expect(names).toEqual(['Onart-report-2026-12-08-1432.zip']);
  const archive = await openArchive(join(out, names[0] ?? ''));
  const texts = new Map<string, string>();
  for (const name of archive.entries.keys()) {
    texts.set(name, (await archive.bytes(name)).toString('utf8'));
  }
  return texts;
};

/** A log of `bytes` made of whole 1 KiB lines. */
const logOf = (bytes: number): Buffer => {
  const line = Buffer.from(`${'x'.repeat(1023)}\n`);
  return Buffer.concat(Array.from({ length: Math.ceil(bytes / line.length) }, () => line)).subarray(
    0,
    bytes,
  );
};

describe('a support report', () => {
  it('blanks every secret this PC holds wherever a log line holds it', async () => {
    const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
      type: 'pkcs8',
      format: 'pem',
    });
    const keyBody = pem
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('-----'))
      .join('');
    const secrets = {
      huggingface: 'hf_SourceKeyHuggingface0001',
      civitai: 'civitai0000secretvalue',
      fal: 'fal-key-0000-1111-2222',
      connection: 'sk-connection-key-3333',
      server: 'sk-llm-server-key-4444',
      apiKey: 'sk-legacy-api-key-5555',
      passwordHash: 'scrypt$c2FsdA$aGFzaHZhbHVlNjY2Ng',
      device: 'f00d'.repeat(16),
      bound: 'b0b0'.repeat(16),
      token: `agent-token-${'z'.repeat(32)}`,
      owner: `owner-token-${'y'.repeat(32)}`,
      bearer: 'abcdefghijklmnop12345',
      basic: 'dXNlcjpwYXNzd29yZA==',
      raw: 'rawheadervalue123456',
      // the cloud client's own scheme (`Authorization: Key <key>`), a `Token` scheme, and a raw header pair, none of them stored
      keyScheme: 'falkeyonlyinthelog0001',
      tokenScheme: 'r8_tokenonlyinthelog02',
      pair: 'pairkeyonlyinthelog003',
    };
    writeFileSync(
      join(data, 'config.json'),
      JSON.stringify({
        sourceKeys: { huggingface: secrets.huggingface, civitai: secrets.civitai },
        cloud: {
          fal: secrets.fal,
          connections: [
            {
              id: 'c-1',
              type: 'openai',
              address: 'http://127.0.0.1:8000',
              key: secrets.connection,
              models: [],
            },
          ],
        },
        llm: {
          apiKey: secrets.apiKey,
          servers: [{ id: 'llm-1', address: 'http://127.0.0.1:1234', key: secrets.server }],
          active: 'llm-1',
        },
        access: { passwordHash: secrets.passwordHash },
        history: { folder: 'D:\\Pictures' },
      }),
    );
    writeFileSync(
      join(data, 'devices.json'),
      JSON.stringify({ version: 1, devices: [{ id: secrets.device, bound: secrets.bound }] }),
    );
    mkdirSync(join(data, 'tls'));
    writeFileSync(join(data, 'tls', 'leaf.key'), pem);
    mkdirSync(join(data, 'shell', 'agent'), { recursive: true });
    writeFileSync(join(data, 'shell', 'agent', 'token'), `${secrets.token}\n`);
    writeFileSync(join(data, 'shell', 'agent', 'owner-token'), secrets.owner);
    const stored = Object.entries(secrets).filter(
      ([name]) => !['bearer', 'basic', 'raw', 'keyScheme', 'tokenScheme', 'pair'].includes(name),
    );
    writeFileSync(
      join(data, 'logs', 'studio.log'),
      [
        ...stored.map(([name, value]) => JSON.stringify({ level: 30, msg: `${name} is ${value}` })),
        JSON.stringify({ level: 50, msg: 'tls', key: pem }),
        `the key's body: ${keyBody}`,
        `GET /v1/models Authorization: Bearer ${secrets.bearer}`,
        `proxy Authorization: Basic ${secrets.basic}`,
        `{"headers":{"authorization":"${secrets.raw}"}}`,
        `POST https://queue.fal.run authorization: Key ${secrets.keyScheme}`,
        `{"headers":{"Authorization":"Token ${secrets.tokenScheme}"}}`,
        `rawHeaders: [ 'authorization', 'Key ${secrets.pair}' ]`,
        'the gallery stays at D:\\Pictures',
        '',
      ].join('\n'),
    );

    await writeReport(sources(), out);

    const entries = await entriesOf();
    const all = [...entries.values()].join('\n');
    for (const value of [...Object.values(secrets), keyBody]) {
      expect(all).not.toContain(value);
    }
    expect(all).not.toContain('PRIVATE KEY');
    const log = entries.get('logs/studio.log') ?? '';
    expect(log.split('[key]').length - 1).toBeGreaterThanOrEqual(stored.length + 5);
    // the folders' paths stay
    expect(log).toContain('D:\\Pictures');
  });

  it('keeps the newest 8 MiB of a log family, says the cut, and stays under the whole bound', async () => {
    const old = join(data, 'logs', 'studio-20261201T000000Z.log');
    writeFileSync(old, logOf(8 * MIB));
    utimesSync(old, new Date('2026-12-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'));
    writeFileSync(join(data, 'logs', 'studio.log'), logOf(12 * MIB));
    for (const name of ['server-console.log', 'engine.log', 'llm.log', 'mcp.log', 'web.log']) {
      writeFileSync(join(data, 'logs', name), logOf(9 * MIB));
    }
    mkdirSync(join(data, 'shell', 'logs'), { recursive: true });
    writeFileSync(join(data, 'shell', 'logs', 'main.log'), logOf(9 * MIB));
    mkdirSync(join(base, 'temp'));
    writeFileSync(join(base, 'temp', 'onart-uninstall-stop.txt'), logOf(9 * MIB));

    const preview = await previewReport(sources());
    const written = await writeReport(sources(), out);

    const studio = written.logs.find((log) => log.family === 'studio');
    expect(studio).toMatchObject({
      part: 'studio',
      files: ['studio.log'],
      bytes: 20 * MIB,
      kept: REPORT_LOG_BYTES,
      cut: true,
    });
    expect(written.logs.every((log) => log.kept <= REPORT_LOG_BYTES && log.cut)).toBe(true);
    // eight families of 8 MiB would pass the file's bound: the last one keeps only what is left
    expect(written.logs.at(-1)).toMatchObject({ family: 'uninstall', part: 'installer' });
    expect(written.logs.at(-1)?.kept).toBeLessThan(REPORT_LOG_BYTES);
    expect(written.bytes).toBeLessThanOrEqual(REPORT_MAX_BYTES);
    expect(preview.bytes).toBeLessThanOrEqual(REPORT_MAX_BYTES);
    const entries = await entriesOf();
    const kept = entries.get('logs/studio.log') ?? '';
    // the cut starts at a whole line: the newest lines, never half of one
    expect(kept.startsWith('x'.repeat(1023))).toBe(true);
    expect(Buffer.byteLength(kept)).toBeLessThanOrEqual(REPORT_LOG_BYTES);
    const report = ReportFileSchema.parse(JSON.parse(entries.get('report.json') ?? ''));
    expect(report.version).toBe(REPORT_VERSION);
    expect(report.logs.find((log) => log.family === 'studio')?.cut).toBe(true);
  });

  it('withholds the assistant’s prompt lines and lists jobs without their prompt', async () => {
    writeFileSync(
      join(data, 'logs', 'llm.log'),
      [
        'srv  load_model: loading model',
        'got exception: {"messages":[{"role":"user","content":"a red fox in the snow"}]}',
        'slot release: done',
        '',
      ].join('\n'),
    );
    const studio = openStudioDatabase({ file: join(data, 'studio.db'), clock: { now: () => NOW } });
    studio.db.exec('PRAGMA foreign_keys = OFF');
    const insert = studio.db.prepare(
      `INSERT INTO jobs (id, turn_id, project_id, thread_id, author, model, mode, seed, state, priority, attempts, error, key, resolved,
        warnings, created_at, started_at, finished_at) VALUES (?, 't', 'p', 'h', 'user', 'flux', 'txt2img', 1, ?, 0, 1, ?, 'k', ?, '[]', ?, ?, ?)`,
    );
    const resolved = JSON.stringify({ request: { prompt: 'a red fox in the snow' } });
    const error = JSON.stringify({ code: 'ENGINE_FAILED', message: 'CUDA out of memory' });
    insert.run(
      'j-new',
      'failed',
      error,
      resolved,
      '2026-12-08T10:00:00.000Z',
      null,
      '2026-12-08T10:01:00.000Z',
    );
    insert.run('j-old', 'done', null, resolved, '2026-11-20T10:00:00.000Z', null, null);
    studio.close();
    const db = openReportDatabase(join(data, 'studio.db'));
    expect(db).toBeDefined();
    if (db === undefined) return;
    try {
      const written = await writeReport(sources({ jobs: readReportJobs(db) }), out);
      expect(written.jobs).toEqual({ count: 1, failed: 1, days: 7 });
      expect(written.logs.find((log) => log.family === 'llm')?.withheld).toBe(1);
    } finally {
      db.close();
    }

    const entries = await entriesOf();
    expect(entries.get('logs/llm.log')).toBe(
      ['srv  load_model: loading model', WITHHELD_LINE, 'slot release: done', ''].join('\n'),
    );
    const report = ReportFileSchema.parse(JSON.parse(entries.get('report.json') ?? ''));
    expect(report.jobs).toEqual([
      {
        id: 'j-new',
        state: 'failed',
        model: 'flux',
        mode: 'txt2img',
        createdAt: '2026-12-08T10:00:00.000Z',
        startedAt: null,
        finishedAt: '2026-12-08T10:01:00.000Z',
        error: { code: 'ENGINE_FAILED', message: 'CUDA out of memory' },
      },
    ]);
    expect([...entries.values()].join('\n')).not.toContain('red fox');
  });

  it('lists the room a job failed for beside its error, and nothing else its error carried', async () => {
    const studio = openStudioDatabase({ file: join(data, 'studio.db'), clock: { now: () => NOW } });
    studio.db.exec('PRAGMA foreign_keys = OFF');
    const error = JSON.stringify({
      code: 'GPU_BUSY',
      message: 'No room to load the model',
      details: {
        reason: 'no-room',
        path: 'D:\\private\\model.safetensors',
        room: {
          needMb: 6000,
          freeMb: 1200,
          holders: [{ who: 'others', mb: 9000, names: ['game.exe'] }],
          note: 'no-fit',
          file: 'D:\\private\\model.safetensors',
        },
      },
    });
    studio.db
      .prepare(
        `INSERT INTO jobs (id, turn_id, project_id, thread_id, author, model, mode, seed, state, priority, attempts, error, key, resolved,
        warnings, created_at) VALUES ('j-room', 't', 'p', 'h', 'user', 'flux', 'txt2img', 1, 'failed', 0, 1, ?, 'k', '{}', '[]', '2026-12-08T10:00:00.000Z')`,
      )
      .run(error);
    studio.close();
    const db = openReportDatabase(join(data, 'studio.db'));
    if (db === undefined) throw new Error('no database');
    try {
      await writeReport(sources({ jobs: readReportJobs(db) }), out);
    } finally {
      db.close();
    }

    const entries = await entriesOf();
    const report = ReportFileSchema.parse(JSON.parse(entries.get('report.json') ?? ''));
    expect(report.jobs[0]?.room).toEqual({
      needMb: 6000,
      freeMb: 1200,
      holders: [{ who: 'others', mb: 9000, names: ['game.exe'] }],
      note: 'no-fit',
    });
    expect(entries.get('report.json')).not.toContain('private');
    // a report written with no studio says so instead of holding a reading
    expect(report).toMatchObject({
      version: REPORT_VERSION,
      memory: null,
      memoryReason: 'no-studio',
    });
  });

  it('reads the jobs while the studio holds a write open on its database', () => {
    const studio = openStudioDatabase({ file: join(data, 'studio.db'), clock: { now: () => NOW } });
    const db = openReportDatabase(join(data, 'studio.db'));
    try {
      studio.db.exec('BEGIN IMMEDIATE');
      expect(
        db === undefined ? undefined : readReportJobs(db)('2026-12-01T00:00:00.000Z', 500),
      ).toEqual([]);
      studio.db.exec('COMMIT');
    } finally {
      db?.close();
      studio.close();
    }
  });

  it('leaves no file and no part when the write fails half way', async () => {
    writeFileSync(join(data, 'logs', 'studio.log'), logOf(MIB));
    writeFileSync(join(data, 'logs', 'engine.log'), logOf(MIB));

    await expect(
      writeReport(sources(), out, () => {
        throw new Error('the disk went away');
      }),
    ).rejects.toMatchObject({ details: { reason: 'write' } });
    expect(readdirSync(out)).toEqual([]);

    const written = await writeReport(sources(), out);
    expect(readdirSync(out)).toEqual(['Onart-report-2026-12-08-1432.zip']);
    expect(written.file.win).toBe(join(out, 'Onart-report-2026-12-08-1432.zip'));
  });
});
