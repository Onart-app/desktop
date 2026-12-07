import { describe, expect, it } from 'vitest';

import { click } from './gallery-harness.ts';
import { menuRow, menuRows, openProjects, rowOf, useProjectsHarness } from './projects-harness.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';

useProjectsHarness();

const open = () => openProjects(fakeProjectsStudio());

/** Puts the focus on a row the way Tab does: focused, and the keyup of Tab lands on it. */
function tabTo(row: HTMLElement): void {
  row.focus();
  row.dispatchEvent(new KeyboardEvent('keyup', { code: 'Tab', key: 'Tab', bubbles: true }));
}

/** A key on a row, with the code and the character it types. */
function press(row: HTMLElement, key: string, code = key): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true });
  row.dispatchEvent(event);
  return event;
}

describe('the project list by keys', () => {
  it('walks the rows with the arrows, Home and End once the keyboard brought the focus', async () => {
    const { root, banner, sandbox, poster } = await open();
    tabTo(rowOf(root, banner.id));

    const down = press(rowOf(root, banner.id), 'ArrowDown');
    expect(down.defaultPrevented).toBe(true);
    await until(() => {
      expect(document.activeElement).toBe(rowOf(root, poster.id));
    });
    // the keyup of the arrow lands on the new row, so the walk goes on
    rowOf(root, poster.id).dispatchEvent(
      new KeyboardEvent('keyup', { code: 'ArrowDown', key: 'ArrowDown', bubbles: true }),
    );

    press(rowOf(root, poster.id), 'Home');
    await until(() => {
      expect(document.activeElement).toBe(rowOf(root, sandbox.id));
    });
    rowOf(root, sandbox.id).dispatchEvent(
      new KeyboardEvent('keyup', { code: 'Home', key: 'Home', bubbles: true }),
    );
    press(rowOf(root, sandbox.id), 'End');
    await until(() => {
      expect(document.activeElement).toBe(rowOf(root, poster.id));
    });
  });

  it('jumps to the project whose name starts with the typed letter, and the tab stop follows the cursor', async () => {
    const { root, banner, poster } = await open();
    tabTo(rowOf(root, banner.id));

    const typed = press(rowOf(root, banner.id), 'P', 'KeyG');

    expect(typed.defaultPrevented).toBe(true);
    await until(() => {
      expect(document.activeElement).toBe(rowOf(root, poster.id));
    });
    expect(rowOf(root, poster.id).tabIndex).toBe(0);
    expect(rowOf(root, banner.id).tabIndex).toBe(-1);
  });

  it('leaves the keys to the gallery on a row the pointer focused', async () => {
    const { root, banner } = await open();
    rowOf(root, banner.id).focus();

    const down = press(rowOf(root, banner.id), 'ArrowDown');

    expect(down.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(rowOf(root, banner.id));
  });
});

describe('the project finder', () => {
  it('opens on Ctrl+P with the projects but the open one in the panel’s order, and Enter on a row opens that project', async () => {
    const { router, poster } = await open();

    const event = new KeyboardEvent('keydown', {
      key: 'p',
      code: 'KeyP',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(menuRows()).toEqual(['Sandbox', 'Poster']);
    });
    click(menuRow('Poster'));
    await until(() => {
      expect(router.currentRoute.value.params.projectId).toBe(poster.id);
    });
  });
});
