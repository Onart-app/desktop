import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { openLogs } from './logger.ts';
import { makeSessionLogs } from './session-logs.ts';

import type { StudioLogs } from './logger.ts';
import type { Workspace } from '@onart/contracts';

const SESSION: Workspace = {
  id: 'wsp_anonymousa',
  name: 'Анонімний сеанс',
  kind: 'anonymous',
  position: 1,
  createdAt: '2026-10-29T10:00:00.000Z',
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};

let dir: string | undefined;
let logs: StudioLogs | undefined;
afterEach(async () => {
  await logs?.close();
  logs = undefined;
  if (dir !== undefined) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    dir = undefined;
  }
});

/** A data dir with its studio.log, a session that lives while `live` holds, and `job_sessionaa` as the session's one id. */
const setup = () => {
  dir = mkdtempSync(join(tmpdir(), 'session-logs-'));
  logs = openLogs(dir);
  const state = { live: true };
  const sessionLogs = makeSessionLogs(
    { hidden: (id) => state.live && id === 'job_sessionaa' },
    { list: () => (state.live ? [SESSION] : []) },
  );
  return { dataDir: dir, studio: logs, state, sessionLogs };
};

describe('makeSessionLogs: the lines about the session’s work', () => {
  it('are dropped, never written to a file, and none reaches the permanent log; a normal job’s stay there', () => {
    const { dataDir, studio, sessionLogs } = setup();
    const generation = studio.logger.child({ module: 'generation' });

    sessionLogs.of(generation, 'job_sessionaa').error({ jobId: 'job_sessionaa' }, 'a session line');
    sessionLogs.of(generation, 'job_normalaaa').error({ jobId: 'job_normalaaa' }, 'a normal line');

    const permanent = readFileSync(studio.file, 'utf8');
    expect(permanent).toContain('a normal line');
    expect(permanent).not.toContain('session');
    expect(existsSync(join(dataDir, 'anonymous'))).toBe(false);
  });

  it('take the engine’s output of a running session job away from the engine log: a writer that keeps nothing, none for a normal job', () => {
    const { sessionLogs } = setup();

    expect(sessionLogs.engineOutput('job_sessionaa')).toBeTypeOf('function');
    expect(sessionLogs.engineOutput('job_normalaaa')).toBeUndefined();
    expect(sessionLogs.engineOutput(null)).toBeUndefined();
  });

  it('stay away from the engine log while a session job outlives its session’s rows', () => {
    const { state, sessionLogs } = setup();
    expect(sessionLogs.engineOutput('job_sessionaa')).toBeTypeOf('function');

    state.live = false;

    expect(sessionLogs.engineOutput('job_sessionaa')).toBeTypeOf('function');
  });

  it('drop a failure of the session itself while it lives, and write it with no message once its rows are gone: a file error’s message names its path', () => {
    const { dataDir, studio, state, sessionLogs } = setup();
    sessionLogs.ofSession(studio.logger).error({ err: new Error('a live failure') }, 'live');
    expect(readFileSync(studio.file, 'utf8')).not.toContain('a live failure');

    state.live = false;
    const locked = join(dataDir, 'anonymous', SESSION.id, 'frames', 'a fox.png');
    const busy = Object.assign(new Error(`EBUSY: unlink '${locked}'`), {
      code: 'EBUSY',
      syscall: 'unlink',
    });
    sessionLogs
      .ofSession(studio.logger)
      .error({ err: busy }, 'the anonymous session could not be purged');

    const permanent = readFileSync(studio.file, 'utf8');
    expect(permanent).toContain('"code":"EBUSY"');
    expect(permanent).toContain('"syscall":"unlink"');
    expect(permanent).not.toContain('a fox');
    expect(permanent).not.toContain('anonymous\\wsp_');
    expect(readdirSync(dataDir)).toEqual(['logs']);
  });
});

describe('llmCall: llama-server writes its own log, so a session call’s lines are cut after it', () => {
  it('cuts the file back to its size before a session call, and leaves a normal project’s call and the lines before it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'llm-log-'));
    try {
      const file = join(dir, 'llm.log');
      writeFileSync(file, 'an earlier line\n');
      const sessionLogs = makeSessionLogs(
        { hidden: (id) => id === 'prj_sessionaaa' },
        { list: () => [SESSION] },
        0,
      );
      const writing = (text: string) => () => {
        appendFileSync(file, text);
        return Promise.resolve('answer');
      };

      expect(
        await sessionLogs.llmCall('prj_sessionaaa', file, writing('slot update, 812 tokens\n')),
      ).toBe('answer');
      expect(readFileSync(file, 'utf8')).toBe('an earlier line\n');

      await sessionLogs.llmCall('prj_normalaaaa', file, writing('a normal call\n'));
      await sessionLogs.llmCall(undefined, file, writing('a load\n'));
      expect(readFileSync(file, 'utf8')).toBe('an earlier line\na normal call\na load\n');

      // a call that fails is cut as well
      await expect(
        sessionLogs.llmCall('prj_sessionaaa', file, () => {
          appendFileSync(file, 'half a call\n');
          return Promise.reject(new Error('the helper failed'));
        }),
      ).rejects.toThrow('the helper failed');
      expect(readFileSync(file, 'utf8')).toBe('an earlier line\na normal call\na load\n');
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});
