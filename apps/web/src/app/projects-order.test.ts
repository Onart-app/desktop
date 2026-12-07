import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import {
  menuRow,
  names,
  openProjects,
  rightClick,
  rowOf,
  useProjectsHarness,
} from './projects-harness.ts';

useProjectsHarness();

// The user's own order of projects: «На початок» / «У кінець» in the row's menu, and a project row dragged by the mouse —
// into «Закріплені» it pins, in «Колекції» it takes the place under the pointer, Esc and a right click put it back.

/** Rows 32 px high stacked in the list's order (happy-dom has no layout): the measure the drag reads. */
const ROW = 32;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(ROW);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    const rows = [
      ...(this.closest('[data-testid="projects-scroll"]')?.querySelectorAll('li') ?? []),
    ];
    // a section starts a little above its first row when it wears a label
    const first = this.dataset.group === undefined ? this : this.querySelector('li');
    const label = this.dataset.group !== undefined && this.querySelector('h3') !== null ? 4 : 0;
    return rows.indexOf(first as HTMLLIElement) * ROW - label;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const open = () => openProjects(fakeProjectsStudio());
const pointer = (type: string, y: number, init: PointerEventInit = {}): PointerEvent =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    clientX: 50,
    clientY: y,
    ...init,
  });
/** Presses on a project's row and drags it to `y` (its place is read from the rows' measure). */
async function dragTo(root: ParentNode, id: string, y: number): Promise<void> {
  rowOf(root, id).dispatchEvent(pointer('pointerdown', 100));
  window.dispatchEvent(pointer('pointermove', 90));
  // the lift is drawn before the pointer moves on, as it is between two frames
  await new Promise((resolve) => setTimeout(resolve, 0));
  window.dispatchEvent(pointer('pointermove', y));
}
const release = (y: number): void => {
  window.dispatchEvent(pointer('pointerup', y));
};

describe('the order of the projects', () => {
  it('«На початок» in a row’s menu puts the project first in its section', async () => {
    const { root, poster, studio } = await open();
    rightClick(rowOf(root, poster.id));
    await until(() => {
      click(menuRow('На початок'));
    });

    await until(() => {
      expect(studio.ordered).toEqual([{ id: poster.id, pinned: false, to: 'first' }]);
    });
  });

  it('a project dragged above the first row with nothing pinned stands first and adds no group; the drop pins it and the groups come', async () => {
    const { root, poster, sandbox, studio } = await open();

    // the first row begins at 0: above it the row stands in the first place and the list gains nothing
    await dragTo(root, poster.id, -5);
    await until(() => {
      expect(names(root)).toEqual(['Poster', 'Sandbox', 'Banner']);
    });
    expect(root.querySelector('[data-group="pinned"]')).toBeNull();
    expect(root.querySelector('h3')).toBeNull();
    release(-5);

    // the groups come with the drop, held on the dropped place until the studio's list shows it
    await until(() => {
      expect(root.querySelector('[data-group="pinned"]')).not.toBeNull();
      expect(studio.ordered).toEqual([{ id: poster.id, pinned: true, to: 'first' }]);
    });
    expect(studio.projects.find((one) => one.id === sandbox.id)?.pinnedAt).toBeUndefined();
  });

  it('a project dragged between two others in «Колекції» is put before the one under it', async () => {
    const { root, poster, banner, studio } = await open();

    // Sandbox is at 0–32 and Банер at 32–64 once the dragged Постер stands last (it is not counted)
    await dragTo(root, poster.id, 40);
    await until(() => {
      expect(names(root)).toEqual(['Sandbox', 'Poster', 'Banner']);
    });
    release(40);

    await until(() => {
      expect(studio.ordered).toEqual([{ id: poster.id, pinned: false, before: banner.id }]);
    });
  });

  it('puts the project back on Esc and on a right click, and asks the studio for nothing', async () => {
    const { root, poster, studio } = await open();
    await dragTo(root, poster.id, -5);
    await until(() => {
      expect(names(root)[0]).toBe('Poster');
    });
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'Escape',
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    release(-5);
    await until(() => {
      expect(names(root)).toEqual(['Sandbox', 'Banner', 'Poster']);
    });
    // an aim at the pin that Esc ended added no group
    expect(root.querySelector('[data-group="pinned"]')).toBeNull();

    await dragTo(root, poster.id, -5);
    await until(() => {
      expect(names(root)[0]).toBe('Poster');
    });
    window.dispatchEvent(pointer('pointermove', -4, { button: 2, buttons: 3 }));
    release(-4);
    await until(() => {
      expect(names(root)).toEqual(['Sandbox', 'Banner', 'Poster']);
    });
    expect(studio.ordered).toEqual([]);
  });
});
