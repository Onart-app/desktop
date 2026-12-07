import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { buildUi } from './ui-door.ts';

import type { EventBus } from '@onart/core';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

/** A door over a bus that records what it published; `waitMs` is short so a missing window ends the test quickly. */
function door(options: { waitMs?: number; rotateBytes?: number } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'onart-ui-door-'));
  folders.push(dataDir);
  const published: { id: string; command: { kind: string } }[] = [];
  const bus = {
    publish: (draft: { type: string; data: unknown }) => {
      published.push(draft.data as (typeof published)[number]);
      return draft;
    },
  } as unknown as EventBus;
  return { ui: buildUi({ bus, dataDir, ...options }), published, dataDir };
}

describe('ui.command', () => {
  it('publishes the command and answers with the first window reply; a late one is not accepted', async () => {
    const { ui, published } = door({ waitMs: 1000 });
    const call = ui.uiCommand({ command: { kind: 'state' } });
    const [event] = published;
    expect(event?.command).toEqual({ kind: 'state' });
    expect(ui.uiReply({ id: event?.id ?? '', done: true, result: { open: true } })).toEqual({
      accepted: true,
    });
    expect(ui.uiReply({ id: event?.id ?? '', done: false, reason: 'busy' })).toEqual({
      accepted: false,
    });
    expect(await call).toEqual({ done: true, result: { open: true } });
  });

  it('says no-window when nobody answers in time, and forgets the call', async () => {
    const { ui, published } = door({ waitMs: 20 });
    expect(await ui.uiCommand({ command: { kind: 'reload' } })).toEqual({
      done: false,
      reason: 'no-window',
    });
    expect(ui.uiReply({ id: published[0]?.id ?? '', done: true })).toEqual({ accepted: false });
  });

  it('ends a waiting call when its caller goes away', async () => {
    const { ui } = door({ waitMs: 10_000 });
    const control = new AbortController();
    const call = ui.uiCommand({ command: { kind: 'history' } }, control.signal);
    control.abort();
    expect(await call).toEqual({ done: false, reason: 'no-window' });
  });
});

describe('ui.log', () => {
  const line = (text: string) => ({ level: 'error' as const, source: 'console' as const, text });

  it('appends the lines as JSON to logs/web.log and keeps one old copy past the size', () => {
    const { ui, dataDir } = door({ rotateBytes: 200 });
    expect(ui.uiLog({ lines: [line('first'), line('second')] })).toEqual({ written: 2 });
    const file = join(dataDir, 'logs', 'web.log');
    const rows = readFileSync(file, 'utf8').trim().split('\n');
    expect(rows.map((row) => (JSON.parse(row) as { msg: string }).msg)).toEqual([
      'first',
      'second',
    ]);
    ui.uiLog({ lines: [line('x'.repeat(300))] });
    ui.uiLog({ lines: [line('third')] });
    expect(readdirSync(join(dataDir, 'logs')).sort()).toEqual(['web.log', 'web.old.log']);
    expect(readFileSync(file, 'utf8')).toContain('third');
    expect(readFileSync(file, 'utf8')).not.toContain('first');
  });
});
