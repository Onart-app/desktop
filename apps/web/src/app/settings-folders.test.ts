import { describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import {
  escape,
  field,
  installPicker,
  notes,
  notesHave,
  openFolders,
  toasts,
  toastUndo,
  typeAndLeave,
  typeIn,
  useFoldersHarness,
  useNewFolder,
} from './folders-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { pickFromPathMenu } from '../testing/path-menu.ts';
import { until } from '../testing/until.ts';

useFoldersHarness();

describe('the folders: the folder dialog of the app', () => {
  it('has «open» and, with the shell bridge, «change» in each row, and commits a pick like Enter', async () => {
    const asked = installPicker(['F:\\Models', null]);
    const studio = fakeFoldersStudio();
    await openFolders(studio, 'engine');
    expect(
      ['models', 'engine'].map((key) => find(`[data-testid="folder-${key}-menu"]`) !== null),
    ).toEqual([true, true]);

    await pickFromPathMenu('folder-models', 'open');
    await until(() => {
      expect(studio.opened).toEqual([studio.pathsInForce.models]);
    });
    await pickFromPathMenu('folder-models', 'change');
    await useNewFolder();
    await until(() => {
      expect(studio.sets).toEqual([{ models: 'F:\\Models' }]);
    });
    expect(asked).toEqual(['models']);
    await until(() => {
      expect(field('models').value).toBe('F:\\Models');
    });
  });

  it('does nothing when the dialog is cancelled', async () => {
    const asked = installPicker([null]);
    const studio = fakeFoldersStudio();
    await openFolders(studio, 'engine');
    await pickFromPathMenu('folder-engine', 'change');
    await until(() => {
      expect(asked).toEqual(['engine']);
    });
    await Promise.resolve();
    expect(studio.sets).toEqual([]);
    expect(field('engine').value).toBe('');
    expect(toasts()).toEqual([]);
  });
});

describe('the folders: committing', () => {
  it('sends one settings.set with only the key that changed, on leaving the field', async () => {
    const studio = fakeFoldersStudio();
    await openFolders(studio, 'engine');
    typeAndLeave('models', 'F:\\Models');
    await useNewFolder();
    await until(() => {
      expect(studio.sets).toEqual([{ models: 'F:\\Models' }]);
    });
    await until(() => {
      expect(field('models').value).toBe('F:\\Models');
      expect(field('models').placeholder).toBe('F:\\Models');
    });
    expect(studio.sets).toHaveLength(1);
  });

  it('does not commit a half-typed path when the window loses focus (dialog, Alt+Tab)', async () => {
    const studio = fakeFoldersStudio();
    await openFolders(studio, 'engine');
    const input = typeIn('models', 'F:\\Ar');
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    input.blur();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(studio.sets).toEqual([]);
    hasFocus.mockRestore();
    input.blur();
    input.focus();
    input.blur();
    await useNewFolder();
    await until(() => {
      expect(studio.sets).toEqual([{ models: 'F:\\Ar' }]);
    });
  });

  it('sends an empty string to go back to the default, and shows the default again', async () => {
    const studio = fakeFoldersStudio();
    studio.settings = { ...studio.settings, paths: { models: 'F:\\Models' } };
    studio.pathsInForce = { ...studio.pathsInForce, models: 'F:\\Models' };
    await openFolders(studio, 'engine');
    typeAndLeave('models', '');
    await until(() => {
      expect(studio.sets).toEqual([{ models: '' }]);
    });
    await until(() => {
      expect(field('models').value).toBe('');
    });
  });

  it('takes the edit back on Esc and keeps the page open', async () => {
    const studio = fakeFoldersStudio();
    studio.settings = { ...studio.settings, paths: { models: 'F:\\Models' } };
    const { router } = await openFolders(studio, 'engine');
    const input = typeIn('models', 'G:\\Typing');
    const event = escape(input);
    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(field('models').value).toBe('F:\\Models');
    });
    expect(studio.sets).toEqual([]);
    expect(router.currentRoute.value.query.settings).toBe('engine');
  });
});

describe('the engine folder', () => {
  it('is in force at once: no note of waiting, the toast «Теку змінено» takes it back', async () => {
    const studio = fakeFoldersStudio();
    await openFolders(studio, 'engine');
    typeAndLeave('engine', 'F:\\Engine');
    await useNewFolder();
    await until(() => {
      expect(studio.sets).toEqual([{ engine: 'F:\\Engine' }]);
    });
    await until(() => {
      expect(toasts().some((toast) => toast.includes(w().common.folderChanged))).toBe(true);
    });
    expect(notes('engine')).toBe(w().web.shared.lib.format.freeRoom('120,0GB')); // the room on the drive, no note of waiting
    await until(() => {
      expect(field('engine').value).toBe('F:\\Engine');
    });

    toastUndo('Теку змінено').click();
    await until(() => {
      expect(studio.sets).toEqual([{ engine: 'F:\\Engine' }, { engine: '' }]);
    });
  });
});

describe('a refusal', () => {
  const refuse = (data: unknown) => ({ message: 'English words never shown', data });

  it('is worded in Ukrainian under the row, with the typed text kept', async () => {
    const studio = fakeFoldersStudio();
    // a gallery with no project in it, so the refusal comes from settings.set
    studio.gallery.studio.projects = [];
    await openFolders(studio);
    studio.refuseNextSet(refuse({ key: 'paths.gallery', reason: 'system-drive' }));
    typeAndLeave('gallery', 'C:\\Art');
    await notesHave('gallery', 'Диск C: системний');
    expect(onPage('[data-testid="folder-refusal"]').getAttribute('role')).toBe('alert');
    expect(field('gallery').value).toBe('C:\\Art');
    expect(document.body.textContent).not.toContain('English words');
  });

  it('says «Бекенд не відповідає» for anything else, and Esc takes the refusal back', async () => {
    const studio = fakeFoldersStudio();
    await openFolders(studio, 'engine');
    studio.refuseNextSet({ code: 'INTERNAL', message: 'boom' });
    typeAndLeave('models', 'F:\\Models');
    await useNewFolder();
    await notesHave('models', 'Бекенд не відповідає');
    const event = escape(field('models'));
    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(notes('models')).not.toContain(w().common.backendSilent);
    });
    expect(field('models').value).toBe('');
  });
});
