import { describe, expect, it } from 'vitest';

import { fakeDebugger } from '../../testing/fakes-agent.ts';
import { consoleEntryOf, createConsoleRing, levelRank } from './console.ts';
import { createCdpSession } from './session.ts';

describe('cdp session', () => {
  it('attaches lazily at the first call, enables the domains in order, then turns focus emulation on', async () => {
    const door = fakeDebugger();
    const session = createCdpSession(door, { focusEmulation: true });
    expect(door.attachCalls).toBe(0);

    await session.send('Page.getLayoutMetrics').catch(() => undefined);
    expect(door.attachCalls).toBe(1);
    expect(door.calls.map((call) => call.method)).toEqual([
      'Runtime.enable',
      'Log.enable',
      'DOM.enable',
      'CSS.enable',
      'Page.enable',
      'Emulation.setFocusEmulationEnabled',
      'Page.getLayoutMetrics',
    ]);
    expect(door.callsOf('Emulation.setFocusEmulationEnabled')[0]?.params).toEqual({
      enabled: true,
    });

    // A second call does not attach or enable again.
    await session.send('Page.getLayoutMetrics').catch(() => undefined);
    expect(door.attachCalls).toBe(1);
    expect(door.callsOf('DOM.enable')).toHaveLength(1);
  });

  it('leaves focus emulation off in the user’s own window', async () => {
    const door = fakeDebugger();
    await createCdpSession(door, { focusEmulation: false }).ensure();
    expect(door.callsOf('Emulation.setFocusEmulationEnabled')).toHaveLength(0);
  });

  it('shares one attach between calls that start together', async () => {
    const door = fakeDebugger();
    const session = createCdpSession(door, { focusEmulation: false });
    await Promise.all([session.ensure(), session.ensure(), session.ensure()]);
    expect(door.attachCalls).toBe(1);
  });

  it('attaches again after the debugger went away, and tells the reset listeners', async () => {
    const door = fakeDebugger();
    const session = createCdpSession(door, { focusEmulation: false });
    let resets = 0;
    session.onReset(() => {
      resets += 1;
    });
    await session.ensure();
    door.lose('target closed');
    expect(resets).toBe(1);
    await session.ensure();
    expect(door.attachCalls).toBe(2);
    expect(door.callsOf('Runtime.enable')).toHaveLength(2);
  });

  it('does not remember a failed attach: the next call tries again', async () => {
    const door = fakeDebugger();
    const session = createCdpSession(door, { focusEmulation: false });
    door.attachFails = 'Another debugger is already attached';
    await expect(session.ensure()).rejects.toThrow('Another debugger');
    door.attachFails = undefined;
    await session.ensure();
    expect(door.attachCalls).toBe(2);
    expect(door.isAttached()).toBe(true);
  });

  it('passes events to the listeners until they stop, and detaches on stop', async () => {
    const door = fakeDebugger();
    const session = createCdpSession(door, { focusEmulation: false });
    const seen: string[] = [];
    const stop = session.onEvent((method) => seen.push(method));
    door.emit('Page.loadEventFired', {});
    stop();
    door.emit('Page.loadEventFired', {});
    expect(seen).toEqual(['Page.loadEventFired']);
    await session.ensure();
    session.stop();
    expect(door.isAttached()).toBe(false);
  });
});

describe('console entries', () => {
  it('joins the arguments of console calls and takes the call site', () => {
    expect(
      consoleEntryOf('Runtime.consoleAPICalled', {
        type: 'warning',
        args: [
          { type: 'string', value: '[Vue warn]: Extraneous non-props attributes' },
          { type: 'number', value: 3 },
          { type: 'object', description: 'Object' },
        ],
        stackTrace: {
          callFrames: [{ url: 'http://127.0.0.1:9271/assets/app.js', lineNumber: 41 }],
        },
      }),
    ).toEqual({
      level: 'warning',
      text: '[Vue warn]: Extraneous non-props attributes 3 Object',
      source: 'http://127.0.0.1:9271/assets/app.js:42',
    });
    expect(consoleEntryOf('Runtime.consoleAPICalled', { type: 'assert', args: [] })).toMatchObject({
      level: 'error',
    });
    expect(
      consoleEntryOf('Runtime.consoleAPICalled', {
        type: 'dir',
        args: [{ type: 'bigint', unserializableValue: '5n' }],
      }),
    ).toEqual({
      level: 'log',
      text: '5n',
    });
  });

  it('turns an uncaught exception into an error entry with its description', () => {
    expect(
      consoleEntryOf('Runtime.exceptionThrown', {
        exceptionDetails: {
          text: 'Uncaught',
          url: 'http://127.0.0.1:9271/assets/app.js',
          lineNumber: 9,
          exception: { description: 'TypeError: x is not a function\n    at app.js:10' },
        },
      }),
    ).toEqual({
      level: 'error',
      text: 'TypeError: x is not a function\n    at app.js:10',
      source: 'http://127.0.0.1:9271/assets/app.js:10',
    });
  });

  it('keeps browser log entries (failed loads) but not the console-api ones it already has', () => {
    expect(
      consoleEntryOf('Log.entryAdded', {
        entry: {
          source: 'network',
          level: 'error',
          text: 'Failed to load resource: 404',
          url: 'http://127.0.0.1:9271/x.png',
        },
      }),
    ).toEqual({
      level: 'error',
      text: 'network: Failed to load resource: 404',
      source: 'http://127.0.0.1:9271/x.png',
    });
    expect(
      consoleEntryOf('Log.entryAdded', {
        entry: { source: 'console-api', level: 'info', text: 'dup' },
      }),
    ).toBeUndefined();
    expect(consoleEntryOf('Page.loadEventFired', {})).toBeUndefined();
  });

  it('ranks levels so «warning» means warning and worse', () => {
    expect(levelRank('error')).toBeGreaterThan(levelRank('warning'));
    expect(levelRank('warning')).toBeGreaterThan(levelRank('info'));
    expect(levelRank('debug')).toBe(0);
  });

  it('keeps the last 1000 entries', async () => {
    const ring = createConsoleRing();
    for (let n = 0; n < 1005; n += 1) ring.push({ level: 'log', text: String(n) });
    const slice = await ring.since(0);
    expect(slice.items).toHaveLength(1000);
    expect(slice.items[0]?.text).toBe('5');
    expect(slice.gap).toBe(true);
  });
});
