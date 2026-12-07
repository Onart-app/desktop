import { pino } from 'pino';
import { describe, expect, it } from 'vitest';

import { makeSessionLogs } from './session-logs.ts';
import { routerLines, warnFrames } from './wire.ts';

import type { Workspace } from '@onart/contracts';

const SESSION_WORKSPACE: Workspace = {
  id: 'wsp_ssssssssss',
  name: 'Сеанс',
  kind: 'anonymous',
  position: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};

describe('the router’s log lines that may be about the anonymous session', () => {
  it('write a helper call’s LoRA block with no owner id when its session has ended: a stale call leaves no session id in the permanent log', () => {
    const written: string[] = [];
    const log = pino({ level: 'info' }, { write: (line: string) => written.push(line) });
    const sessionLogs = makeSessionLogs({ hidden: () => false }, { list: () => [] });
    const lines = routerLines(log, sessionLogs, 'E:\\data');

    lines.onLorasBlock({ loras: 2, blockChars: 40, trimmed: false, owner: 'prj_endedsessio' });

    expect(written.join('')).toContain('loras block');
    expect(written.join('')).not.toContain('prj_endedsessio');
  });

  it('keep a ref of a kept frame out of the permanent log: its id is the session’s', () => {
    const written: string[] = [];
    const log = pino({ level: 'info' }, { write: (line: string) => written.push(line) });
    // its row is gone, as for the one ref this line is about: no lookup says it is the session's
    const sessionLogs = makeSessionLogs(
      { hidden: () => false },
      { list: () => [SESSION_WORKSPACE] },
    );

    warnFrames(
      log,
      sessionLogs,
      'E:\\data',
    )('a ref of a kept frame is gone', {
      ref: 'ast_ssssssssss',
    });

    expect(written).toEqual([]);
  });
});
