import { describe, expect, it, vi } from 'vitest';

import { UI_LOG_BATCH_MS } from '@onart/contracts';

import { flipTouchesSession } from './actions.ts';
import { createDoor } from './door.ts';
import { startFrontLog } from './front-log.ts';

import type { DoorPorts, UiCommandEnvelope } from './door.ts';
import type { ActEntry } from '../../shared/lib/index.ts';
import type { UiCommand, UiResult } from '@onart/contracts';

const NOW = Date.parse('2026-11-09T10:00:10.000Z');

const event = (
  id: string,
  command: UiCommand = { kind: 'state' },
  at = '2026-11-09T10:00:09.000Z',
): UiCommandEnvelope => ({ id: 1, type: 'ui.command', at, data: { id, command } }) as never;

/** A gate over ports that record what they were asked; each port can be overridden. */
function gate(over: Partial<DoorPorts> = {}) {
  const replies: { id: string; result: UiResult }[] = [];
  const run = vi.fn((): Promise<UiResult> =>
    Promise.resolve({ done: true, result: { ran: true } }),
  );
  const hear = createDoor({
    onPc: () => true,
    busy: () => false,
    now: () => NOW,
    run,
    allowed: () => Promise.resolve(true),
    reply: (id, result) => {
      replies.push({ id, result });
      return Promise.resolve();
    },
    ...over,
  });
  return { hear, replies, run };
}

describe('the window door', () => {
  it('runs a command and sends its answer back under the command id', async () => {
    const { hear, replies, run } = gate();
    await hear(event('a'));
    expect(run).toHaveBeenCalledOnce();
    expect(replies).toEqual([{ id: 'a', result: { done: true, result: { ran: true } } }]);
  });

  it("ignores another device's window and a command a resumed stream replays", async () => {
    const other = gate({ onPc: () => false });
    await other.hear(event('a'));
    const old = gate();
    await old.hear(event('b', { kind: 'state' }, '2026-11-09T10:00:04.000Z'));
    expect(other.run).not.toHaveBeenCalled();
    expect(old.run).not.toHaveBeenCalled();
    expect([...other.replies, ...old.replies]).toEqual([]);
  });

  it('acts once on a command the stream delivers twice', async () => {
    const { hear, replies } = gate();
    await hear(event('a'));
    await hear(event('a'));
    expect(replies).toHaveLength(1);
  });

  it('answers busy and nothing else while the anonymous session is on screen, and runs nothing', async () => {
    const { hear, replies, run } = gate({ busy: () => true });
    await hear(event('a', { kind: 'fill', fill: { prompt: 'a secret' } }));
    expect(run).not.toHaveBeenCalled();
    expect(replies).toEqual([{ id: 'a', result: { done: false, reason: 'busy' } }]);
  });

  it('refuses a frame the agent may not name before anything moves', async () => {
    const asked: string[][] = [];
    const { hear, replies, run } = gate({
      allowed: (ids) => {
        asked.push([...ids]);
        return Promise.resolve(false);
      },
    });
    await hear(
      event('a', { kind: 'show', show: { frame: 'frm_0000000001', select: ['frm_0000000002'] } }),
    );
    expect(asked).toEqual([['frm_0000000001', 'frm_0000000002']]);
    expect(run).not.toHaveBeenCalled();
    expect(replies[0]?.result).toMatchObject({ done: false, reason: 'not-found' });
  });

  it('answers refused when the window fails, so the caller is not left to wait', async () => {
    const { hear, replies } = gate({ run: () => Promise.reject(new Error('boom')) });
    await hear(event('a'));
    expect(replies[0]?.result).toMatchObject({ done: false, reason: 'refused' });
  });
});

describe('a flip of the action history', () => {
  const row = (id: string, extra: Partial<ActEntry> = {}): ActEntry => ({
    id,
    label: id,
    at: 0,
    state: 'done',
    undo: () => undefined,
    redo: () => undefined,
    ...extra,
  });
  const undone = { state: 'undone' } as const;
  const session = { session: true } as const;

  it('stops at a row of the anonymous session, which an agent never flips', () => {
    const top = [row('a'), row('s', session)];
    expect(flipTouchesSession(top, { kind: 'undo' }, 0)).toBe(true);
    expect(flipTouchesSession([row('s', session), row('a')], { kind: 'undo' }, 0)).toBe(false);
    expect(flipTouchesSession([row('s', { ...session, ...undone })], { kind: 'redo' }, 0)).toBe(
      true,
    );
    expect(flipTouchesSession(top, { kind: 'back', row: 'a' }, 0)).toBe(true);
    expect(flipTouchesSession(top, { kind: 'back', row: null }, 0)).toBe(true);
    expect(flipTouchesSession(top, { kind: 'back', row: 's' }, 0)).toBe(true);
    expect(flipTouchesSession([row('s', session), row('a')], { kind: 'back', row: 's' }, 0)).toBe(
      true,
    );
    expect(flipTouchesSession([row('s', session), row('a')], { kind: 'back', row: null }, 0)).toBe(
      true,
    );
    expect(
      flipTouchesSession([row('s', session), row('a'), row('b')], { kind: 'back', row: 'a' }, 0),
    ).toBe(false);
  });
});

describe('the front log', () => {
  it('holds what a page said while it cannot tell what is on screen, and drops it if that was the session', () => {
    vi.useFakeTimers();
    const { error } = console;
    console.error = () => undefined;
    const send = vi.fn(() => Promise.resolve());
    let unsure = true;
    let busy = false;
    const stop = startFrontLog({ send, busy: () => busy, unsure: () => unsure, now: () => 0 });
    console.error('said at load');
    vi.advanceTimersByTime(UI_LOG_BATCH_MS);
    expect(send).not.toHaveBeenCalled();

    unsure = false;
    busy = true;
    vi.advanceTimersByTime(UI_LOG_BATCH_MS);
    expect(send).not.toHaveBeenCalled();

    busy = false;
    console.error('said later');
    vi.advanceTimersByTime(UI_LOG_BATCH_MS);
    expect(send).toHaveBeenCalledTimes(1);
    stop();
    console.error = error;
    vi.useRealTimers();
  });
});
