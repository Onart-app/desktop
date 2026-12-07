import { afterEach, describe, expect, it } from 'vitest';

import { click, need } from './gallery-harness.ts';
import {
  menuRow,
  menuRows,
  openProjects,
  rightClick,
  rowOf,
  toastText,
  typeInto,
  useProjectsHarness,
} from './projects-harness.ts';
import { w } from '../shared/i18n/index.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { pickFromPathMenu } from '../testing/path-menu.ts';
import { until } from '../testing/until.ts';

useProjectsHarness();

afterEach(() => {
  Reflect.deleteProperty(window, 'onartShell');
});

const open = () => openProjects(fakeProjectsStudio());

const dialog = (): HTMLElement | null => document.querySelector('[role="alertdialog"]');

/** Opens «Змінити теку…» from the menu of project `id` and waits for the dialog. */
async function askRelocate(root: ParentNode, id: string): Promise<HTMLElement> {
  rightClick(rowOf(root, id));
  await until(() => {
    expect(menuRows()).toContain(w().common.changeFolder);
  });
  click(menuRow('Змінити теку…'));
  await until(() => {
    expect(dialog()).not.toBeNull();
  });
  return need(document.body, '[role="alertdialog"]');
}

function field(): HTMLInputElement {
  const input = need(document.body, '[data-testid="relocate-field"] input');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error('the field is not an input');
  }
  return input;
}

describe('«Змінити теку…»', () => {
  it('opens a dialog holding the current root, keeps the draft on a refusal, then says how many frames were found and undoes with the old root', async () => {
    const { root, refuse, studio, relocations, banner } = await open();
    refuse.relocate = { code: 'INVALID_INPUT', reason: 'no-files' };
    const question = await askRelocate(root, banner.id);
    expect(field().value).toBe(banner.outputRoot.win);
    expect(document.activeElement).toBe(field());

    typeInto(field(), 'E:\\Elsewhere');
    click(need(question, '[data-testid="confirm-action"]'));
    await until(() => {
      expect(need(document.body, '[data-testid="relocate-refusal"]').textContent).toContain(
        w().web.widgets.cProjectsPanel.relocate.noFiles,
      );
    });
    expect(dialog()).not.toBeNull();
    expect(field().value).toBe('E:\\Elsewhere');
    expect(toastText()).toBe('');

    typeInto(field(), 'E:\\Fern\\banner');
    click(need(question, '[data-testid="confirm-action"]'));
    await until(() => {
      expect(toastText()).toContain(
        w().web.widgets.cProjectsPanel.relocate.found({
          found: 3,
          frames: 3,
          noun: w().web.shared.lib.plural.frameGenitive(3),
        }),
      );
    });
    expect(dialog()).toBeNull();
    expect(relocations.map(({ outputRoot }) => outputRoot)).toEqual([
      'E:\\Elsewhere',
      'E:\\Fern\\banner',
    ]);
    expect(studio.projects).toHaveLength(3);

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(relocations).toHaveLength(3);
    });
    expect(relocations[2]).toEqual({
      id: banner.id,
      outputRoot: banner.outputRoot.win,
      undo: true,
    });
  });

  it('shows «Обрати теку» only with the shell’s bridge, which opens in the current root’s parent', async () => {
    const { root, banner } = await open();
    const closed = await askRelocate(root, banner.id);
    expect(closed.querySelector('[data-testid="relocate-menu"]')).toBeNull();
    click(need(closed, '[data-testid="confirm-action"]'));
    await until(() => {
      expect(dialog()).toBeNull();
    });

    const asked: unknown[][] = [];
    Reflect.set(window, 'onartShell', {
      startDrag: () => Promise.resolve({ ok: true }),
      reveal: () => Promise.resolve({ ok: true }),
      pickFolder: (...args: unknown[]) => {
        asked.push(args);
        return Promise.resolve('E:\\Fern\\banner');
      },
    });
    await askRelocate(root, banner.id);
    await pickFromPathMenu('relocate', 'change');

    await until(() => {
      expect(field().value).toBe('E:\\Fern\\banner');
    });
    expect(asked).toEqual([['project', 'E:\\out']]);
  });
});
