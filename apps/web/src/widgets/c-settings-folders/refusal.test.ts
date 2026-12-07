import { PATH_REFUSAL_REASONS, PATH_REFUSAL_WHATS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { formatGb } from '../../shared/lib/index.ts';
import { refusalOf } from './refusal.ts';

const invalid = (data: unknown) =>
  Object.assign(new Error('English'), { code: 'INVALID_INPUT', data });
const conflict = (data: unknown) => Object.assign(new Error('English'), { code: 'CONFLICT', data });
const silent = (): string => w().common.backendSilent;

describe('refusalOf', () => {
  it('words the system drive and a missing drive with the letter that was typed', () => {
    const path = w().web.entities.settings.path;
    expect(refusalOf(invalid({ reason: 'system-drive' }), 'c:\\x').text).toBe(
      path.systemDrive('C'),
    );
    expect(refusalOf(invalid({ reason: 'no-drive' }), 'z:/x').text).toBe(path.noDrive('Z'));
    expect(refusalOf(invalid({ reason: 'system-drive' }), 'nonsense').text).toBe(
      path.systemDrive('C'),
    );
  });

  it('words every reason and every folder it can name', () => {
    for (const reason of PATH_REFUSAL_REASONS) {
      for (const what of reason === 'inside' || reason === 'holds'
        ? PATH_REFUSAL_WHATS
        : [undefined]) {
        const { text } = refusalOf(invalid({ key: 'to', reason, what }), 'F:\\x');
        expect(text, `${reason} ${String(what)}`).not.toBe(silent());
        expect(text, `${reason} ${String(what)}`).not.toContain('English');
      }
    }
  });

  it('keeps the exact words of the design', () => {
    const path = w().web.entities.settings.path;
    const line = (reason: string, what?: string) =>
      refusalOf(invalid({ reason, ...(what === undefined ? {} : { what }) }), 'F:\\x').text;
    expect(line('not-local')).toBe(path.plain['not-local']);
    expect(line('inside', 'desktop-models')).toBe(path.inside['desktop-models']);
    expect(line('inside', 'service')).toBe(path.inside.service);
    expect(line('holds', 'models')).toBe(path.holds.models);
    expect(line('drive-root')).toBe(path.plain['drive-root']);
    expect(line('occupied')).toBe(path.plain.occupied);
  });

  it("says «Неповний шлях» for the schema's refusal", () => {
    expect(refusalOf(invalid({ issues: [{ path: 'paths.models', message: 'x' }] }), 'x').text).toBe(
      w().web.entities.settings.path.incomplete,
    );
  });

  it('reads a conflict: the sizes, a running move (refetch the status), a busy queue (refetch it)', () => {
    const GIB = 1024 ** 3;
    const words = w().web.widgets.cSettingsFolders;
    expect(
      refusalOf(conflict({ reason: 'low-disk', needBytes: 18.2 * GIB, freeBytes: 3.1 * GIB }), '')
        .text,
    ).toBe(words.refusal.lowDiskSizes(formatGb(18.2 * GIB), formatGb(3.1 * GIB)));
    expect(refusalOf(conflict({ reason: 'low-disk' }), '').text).toBe(words.refusal.lowDisk);
    // a move that already runs is the studio's state, told in a toast and never under the row
    expect(refusalOf(conflict({ reason: 'running' }), '')).toEqual({
      text: words.refusal.running,
      refetch: 'status',
      toast: true,
    });
    expect(refusalOf(conflict({ reason: 'busy' }), '')).toEqual({
      text: words.queueBusy,
      refetch: 'queue',
    });
    // an engine that is not the studio's own has its own words, not the silent backend's
    expect(refusalOf(conflict({ reason: 'not-owned' }), '').text).toBe(words.refusal.notOwned);
    // a folder another copy of Onart uses says so under the row, with that copy's folder, never as a toast
    expect(refusalOf(conflict({ reason: 'shared', by: 'E:\\Studio-dev' }), '')).toEqual({
      text: words.refusal.shared('E:\\Studio-dev'),
    });
  });

  it('says «Бекенд не відповідає» for anything else', () => {
    expect(refusalOf(new Error('network'), '').text).toBe(silent());
    expect(refusalOf(null, '').text).toBe(silent());
    expect(refusalOf(invalid({ reason: 'strange' }), '').text).toBe(silent());
    expect(refusalOf(invalid({ reason: 'inside' }), '').text).toBe(silent());
    expect(refusalOf(conflict({ reason: 'moving' }), '').text).toBe(silent());
    expect(refusalOf(invalid({ file: 'x' }), '').text).toBe(silent());
  });
});
