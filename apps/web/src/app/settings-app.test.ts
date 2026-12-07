import { describe, expect, it } from 'vitest';

import { projectCount } from '../entities/gallery-move/index.ts';
import { w } from '../shared/i18n/index.ts';
import { fakeAppStudio, installShell } from '../testing/app-studio.ts';
import {
  autostartState,
  dataInput,
  dataNoteText,
  noteHas,
  openAppSection,
  pickAutostart,
  pressEnter,
  pressTestId,
  typeData,
  useAppHarness,
} from './app-harness.ts';
import { escape, toasts } from './folders-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { pickFromPathMenu } from '../testing/path-menu.ts';
import { until } from '../testing/until.ts';

useAppHarness();

describe('the «Застосунок» section: changing the data folder', () => {
  it('judges the typed folder on Enter, asks once with the facts, and sends exactly one setDataFolder', async () => {
    const shell = installShell();
    const studio = fakeAppStudio();
    studio.verdicts.set('F:\\Work', {
      ok: true,
      kind: 'onart',
      path: 'F:\\Work',
      projects: 3,
      frames: 120,
    });
    await openAppSection(studio);
    pressEnter(await typeData('F:\\Work'));
    const opens = w().web.widgets.cSettingsApp.dataFolder.openWith(projectCount(3));
    await noteHas(opens);
    expect(dataNoteText()).toBe(`${opens}${w().common.cancel}`);
    expect(dataInput().value).toBe('F:\\Work');
    expect(studio.checks).toEqual(['F:\\Work']);
    // the judge is read-only: nothing reached the shell yet
    expect(shell.moves).toEqual([]);
    pressTestId('app-data-confirm');
    pressTestId('app-data-confirm');
    await until(() => {
      expect(shell.moves).toEqual(['F:\\Work']);
    });
    // the page stays: the studio serves the new folder, the row shows it and one toast says so
    await until(() => {
      expect(toasts()).toEqual([w().web.widgets.cSettingsApp.dataFolder.changed]);
      expect(dataInput().value).toBe('F:\\Work');
      expect(dataNoteText()).toBe('');
    });
    expect(find('[data-testid="app-data-confirm"]')).toBeNull();
  });

  it('checks a folder chosen in the dialog like Enter, and does nothing when the dialog is cancelled', async () => {
    const shell = installShell({ picks: [null, 'F:\\Picked'] });
    const studio = fakeAppStudio();
    await openAppSection(studio);
    await pickFromPathMenu('app-data', 'change');
    await until(() => {
      expect(shell.asked).toEqual(['data']);
    });
    expect(studio.checks).toEqual([]);
    await pickFromPathMenu('app-data', 'change');
    await noteHas('Відкрити порожню');
    expect(dataInput().value).toBe('F:\\Picked');
    expect(shell.asked).toEqual(['data', 'data']);
  });

  it('judges on focus leaving the field, but not when focus goes into the confirm', async () => {
    installShell();
    const studio = fakeAppStudio();
    await openAppSection(studio);
    const input = await typeData('F:\\Blur');
    input.blur();
    await noteHas('Відкрити порожню');
    expect(studio.checks).toEqual(['F:\\Blur']);
    // focus moving into the note (the confirm button) is not a new question
    input.focus();
    onPage('[data-testid="app-data-confirm"]').focus();
    await Promise.resolve();
    expect(studio.checks).toEqual(['F:\\Blur']);
    expect(dataNoteText()).toContain(w().web.widgets.cSettingsApp.dataFolder.openEmpty);
  });

  it('takes the confirm back with «Скасувати» and Esc, and sends nothing', async () => {
    const shell = installShell();
    await openAppSection(fakeAppStudio());
    pressEnter(await typeData('F:\\Cancel'));
    await noteHas('Відкрити');
    pressTestId('app-data-cancel');
    await until(() => {
      expect(dataNoteText()).toBe('');
    });
    expect(dataInput().value).toBe('E:\\MyStudio\\data');

    const input = await typeData('F:\\Cancel2');
    pressEnter(input);
    await noteHas('Відкрити');
    const event = escape(input);
    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(dataNoteText()).toBe('');
    });
    expect(dataInput().value).toBe('E:\\MyStudio\\data');
    expect(shell.moves).toEqual([]);
  });

  it('takes the edit back on Esc, and with nothing left to take back Esc goes to the page', async () => {
    installShell();
    const { router } = await openAppSection(fakeAppStudio());
    await typeData('F:\\Half');
    expect(escape(dataInput()).defaultPrevented).toBe(true);
    await until(() => {
      expect(dataInput().value).toBe('E:\\MyStudio\\data');
    });
    escape(dataInput());
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBeUndefined();
    });
  });

  it('disables «Відкрити» and says «Черга не порожня» in the same line while jobs run, and enables it after', async () => {
    const shell = installShell();
    const studio = fakeAppStudio();
    await openAppSection(studio);
    studio.setQueue({ running: 'job_0000000001', queued: 1 });
    pressEnter(await typeData('F:\\Work'));
    await noteHas(w().web.widgets.cSettingsApp.dataFolder.busy);
    expect((onPage('[data-testid="app-data-confirm"]') as HTMLButtonElement).disabled).toBe(true);
    expect(dataNoteText()).toBe(
      `${w().web.widgets.cSettingsApp.dataFolder.openEmpty}${w().common.cancel}${w().web.widgets.cSettingsApp.dataFolder.busy}`,
    );
    // the focus lands on the button that works
    await until(() => {
      expect(document.activeElement).toBe(onPage('[data-testid="app-data-cancel"]'));
    });
    pressTestId('app-data-confirm');
    expect(shell.moves).toEqual([]);
    studio.setQueue({ running: null, queued: 0 });
    await until(() => {
      expect((onPage('[data-testid="app-data-confirm"]') as HTMLButtonElement).disabled).toBe(
        false,
      );
    });
  });

  it('does not ask about the folder in use, an empty field or the same folder spelled otherwise', async () => {
    installShell();
    const studio = fakeAppStudio();
    await openAppSection(studio);
    pressEnter(await typeData('e:/mystudio/data/'));
    pressEnter(await typeData('   '));
    await Promise.resolve();
    expect(studio.checks).toEqual([]);
    expect(dataInput().value).toBe('E:\\MyStudio\\data');
  });
});

describe('the «Застосунок» section: refusals in words', () => {
  it('words a system drive as «Диск C: системний», keeping the typed text', async () => {
    const verdict = { reason: 'system-drive' as const };
    const typed = 'c:\\Data';
    const words = 'Диск C: системний';
    const shell = installShell();
    const studio = fakeAppStudio();
    studio.verdicts.set(typed, {
      ok: false,
      kind: 'refused',
      path: typed,
      message: 'English words that must never show',
      ...verdict,
    });
    await openAppSection(studio);
    pressEnter(await typeData(typed));
    await noteHas(words);
    expect(dataNoteText()).not.toContain('English');
    expect(onPage('[data-testid="app-data-refusal"]').getAttribute('role')).toBe('alert');
    expect(dataInput().value).toBe(typed);
    expect(find('[data-testid="app-data-confirm"]')).toBeNull();
    expect(shell.moves).toEqual([]);
  });

  it("words the shell's busy answer as «Черга не порожня» and leaves the page as it was", async () => {
    const answer = { ok: false as const, reason: 'busy' as const };
    const words = 'Черга не порожня';
    const shell = installShell({ moveAnswer: answer });
    await openAppSection(fakeAppStudio());
    pressEnter(await typeData('F:\\Work'));
    await noteHas('Відкрити');
    pressTestId('app-data-confirm');
    await noteHas(words);
    expect(shell.moves).toEqual(['F:\\Work']);
    expect(dataInput().value).toBe('F:\\Work');
    expect(find('[data-testid="app-data-confirm"]')).toBeNull();
  });
});

describe('the «Застосунок» section: starting with Windows', () => {
  it('shows what Windows has and writes a pick once, showing what was read back', async () => {
    const shell = installShell({ autostart: { available: true, enabled: true } });
    await openAppSection(fakeAppStudio());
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
    await openAppSection(fakeAppStudio());
    pickAutostart('Увімкнено');
    await until(() => {
      expect(toasts()).toEqual([w().web.entities.workspace.look.notSaved]);
    });
    expect(shell.writes).toEqual([true]);
    expect(autostartState()).toEqual({ Вимкнено: true, Увімкнено: false });
  });

  it('reads Windows again when the window gets focus, so a change made elsewhere shows', async () => {
    const shell = installShell();
    await openAppSection(fakeAppStudio());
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
