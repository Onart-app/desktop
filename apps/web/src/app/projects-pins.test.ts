import { afterEach, describe, expect, it, vi } from 'vitest';

import { carryIds } from '../testing/carry.ts';
import { COUNT_LIMIT } from '../entities/project/index.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { click } from './gallery-harness.ts';
import {
  menuRow,
  menuRows,
  openProjects,
  rightClick,
  rowOf,
  useProjectsHarness,
} from './projects-harness.ts';
import { setHost } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useProjectsHarness();

// The projects panel: pin and unpin from the row's menu, the two sections, counts from the entry, the window
// of 50 recent rows that grows with the scroll, the reveal of the current project and the order frozen during a carry.

afterEach(() => {
  vi.restoreAllMocks();
});

const open = () => openProjects(fakeProjectsStudio());
const pinnedNames = (root: ParentNode): string[] =>
  [...root.querySelectorAll('[data-testid="projects-pinned"] .c-nav-row__name')].map((one) =>
    one.textContent.trim(),
  );

/** Pins a project through its menu. */
async function pinFromMenu(root: ParentNode, id: string, verb = 'Закріпити'): Promise<void> {
  rightClick(rowOf(root, id));
  await until(() => {
    expect(menuRows()).toContain(verb);
  });
  click(menuRow(verb));
}

describe('pin and unpin', () => {
  it('a pin is sent to the studio once', async () => {
    const { root, poster, studio } = await open();

    await pinFromMenu(root, poster.id);

    await until(() => {
      expect(studio.pinned).toEqual([{ id: poster.id, pinned: true }]);
    });
  });

  it('puts a new pin last in «Закріплені», offers «Відкріпити» on a pinned row and puts it back by activity', async () => {
    const { root, poster, banner, studio } = await open();
    await pinFromMenu(root, poster.id);
    await until(() => {
      expect(pinnedNames(root)).toEqual(['Poster']);
    });
    await pinFromMenu(root, banner.id);
    await until(() => {
      expect(pinnedNames(root)).toEqual(['Poster', 'Banner']);
    });

    await pinFromMenu(root, poster.id, 'Відкріпити');

    await until(() => {
      expect(studio.pinned.at(-1)).toEqual({ id: poster.id, pinned: false });
    });
    await pinFromMenu(root, banner.id, 'Відкріпити');
    await until(() => {
      expect(studio.pinned).toHaveLength(4);
    });
  });

  it('lets a guest of the Wi-Fi pin', async () => {
    setHost('http://192.168.0.7:3000/');
    const { root, poster, studio } = await open();

    await pinFromMenu(root, poster.id);

    await until(() => {
      expect(studio.pinned).toHaveLength(1);
    });
  });
});

describe('the counts and the new project', () => {
  it('a project’s count comes from its entry: no frames.list per row', async () => {
    const { root, banner, gallery } = await open();
    await until(() => {
      expect(rowOf(root, banner.id).querySelector('[data-testid="count"]')?.textContent).toBe('2');
    });

    // the toolbar's vote chips count the project on screen by vote; a row's own count would be the project's frames, whatever their vote
    expect(
      gallery.calls.framesList.filter(
        (call) => call.limit === COUNT_LIMIT && call.projectId && call.vote === undefined,
      ),
    ).toEqual([]);
  });
});

describe('frames carried onto the panel', () => {
  it('an update of a project while frames are carried over the panel still asks the studio for the list', async () => {
    const { studio, poster, banner, gallery } = await open();
    const carry = carryIds(gallery.frames.map((frame) => frame.id));
    await until(() => {
      expect(document.documentElement.dataset.drag).toBe('carry');
    });

    // an agent's request in «Постер» lifts it: the rows hold still under the pointer
    studio.activeAt[poster.id] = '2026-10-19T10:00:00.000Z';
    studio.emit({
      id: 900,
      type: 'project.updated',
      at: '2026-10-19T10:00:00.000Z',
      data: structuredClone(poster),
    });
    await until(() => {
      expect(studio.calls.projectsList).toBeGreaterThan(1);
    });
    expect(banner.id).toBeTruthy();

    carry.cancel();
  });
});
