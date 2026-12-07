import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { lanNote } from './lan-switch.ts';

describe('lanNote', () => {
  it('says nothing for a switch that is simply on or off: the switch says it', () => {
    expect(lanNote({ configured: false, inForce: true, pinned: false }).parts).toEqual([]);
    expect(lanNote({ configured: false, inForce: false, pinned: false }).parts).toEqual([]);
    expect(lanNote({ configured: true, inForce: true, pinned: false }).parts).toEqual([]);
  });

  it('says the setting is given at start for a --port process, which never takes it', () => {
    expect(lanNote({ configured: true, inForce: false, pinned: true })).toEqual({
      kind: 'facts',
      parts: [w().web.shared.lib.lanWords.pinned],
    });
  });

  it('names the network the studio closed the access on, until the access is on again', () => {
    const notice = {
      reason: 'unknown-network',
      network: 'Cafe',
      at: '2026-10-18T10:00:00.000Z',
    } as const;
    expect(lanNote({ configured: false, inForce: false, pinned: false, notice }).parts).toEqual([
      w().web.shared.lib.lanWords.newNetwork('Cafe'),
    ]);
    expect(lanNote({ configured: true, inForce: true, pinned: false, notice }).parts).toEqual([]);
  });

  it('says the network could not be read when the notice names none', () => {
    const notice = { reason: 'unknown-network', at: '2026-10-18T10:00:00.000Z' } as const;
    expect(lanNote({ configured: false, inForce: false, pinned: false, notice }).parts).toEqual([
      w().web.shared.lib.lanWords.unreadNetwork,
    ]);
  });

  it('says why no device is served while the access is on and the https door could not open', () => {
    const base = { configured: true, inForce: false, pinned: false };
    expect(lanNote({ ...base, httpsProblem: { reason: 'busy', port: 9244 } }).parts).toEqual([
      w().web.shared.lib.lanWords.httpsBusy(9244),
    ]);
    expect(lanNote({ ...base, httpsProblem: { reason: 'failed' } }).parts).toEqual([
      w().web.shared.lib.lanWords.httpsFailed,
    ]);
  });
});
