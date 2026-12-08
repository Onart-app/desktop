import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { installShell } from '../testing/app-studio.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';
import { autostartState, openAppSection, pickAutostart, useAppHarness } from './app-harness.ts';
import { toasts } from './folders-harness.ts';

useAppHarness();

describe('the «Застосунок» section: starting with Windows', () => {
  it('shows what Windows has and writes a pick once, showing what was read back', async () => {
    const shell = installShell({ autostart: { available: true, enabled: true } });
    await openAppSection(fakeSettingsStudio());
    expect(autostartState()).toEqual({ Вимкнено: false, Увімкнено: true });
    pickAutostart('Вимкнено');
    await until(() => {
      expect(shell.writes).toEqual([false]);
      expect(autostartState()).toEqual({ Вимкнено: true, Увімкнено: false });
    });
    expect(shell.autostart.enabled).toBe(false);
    // pressing the item that is already on writes nothing
    pickAutostart('Вимкнено');
    await Promise.resolve();
    expect(shell.writes).toEqual([false]);
  });

  it('puts the switch back and says so when Windows did not take the write', async () => {
    const shell = installShell({ refuseAutostart: true });
    await openAppSection(fakeSettingsStudio());
    pickAutostart('Увімкнено');
    await until(() => {
      expect(toasts()).toEqual([w().web.entities.workspace.look.notSaved]);
    });
    expect(shell.writes).toEqual([true]);
    expect(autostartState()).toEqual({ Вимкнено: true, Увімкнено: false });
  });

  it('reads Windows again when the window gets focus, so a change made elsewhere shows', async () => {
    const shell = installShell();
    await openAppSection(fakeSettingsStudio());
    expect(autostartState()).toEqual({ Вимкнено: true, Увімкнено: false });
    const before = shell.reads();
    // the tray's tumbler or Windows' Startup apps turned it on meanwhile
    shell.autostart = { available: true, enabled: true };
    window.dispatchEvent(new Event('focus'));
    await until(() => {
      expect(shell.reads()).toBe(before + 1);
      expect(autostartState()).toEqual({ Вимкнено: false, Увімкнено: true });
    });
  });
});
