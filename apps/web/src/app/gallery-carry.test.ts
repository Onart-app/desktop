import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { carryFromTile } from '../testing/carry.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import {
  click,
  mountGallery,
  need,
  press,
  stubScrollArea,
  tileOf,
  tilesOf,
} from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';
import { until } from '../testing/until.ts';

// Frames carried by the pointer from a tile (revised): to the references zone, the prompt field and a
// project row of the left panel, the closed hand and the open one, Esc, and a release that is not a drop.

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** A gallery of `count` frames, opened on its project; resolves once every tile is drawn. */
const setup = async (count: number, make: (i: number) => Record<string, unknown> = () => ({})) => {
  const gallery = makeFakeGallery();
  // the zone takes pictures only for a model that takes references
  gallery.models = gallery.models.map((model) => ({
    ...model,
    modes: [
      ...model.modes,
      {
        name: 'ref',
        label: 'References',
        inputs: { refs: { min: 1, max: 10 }, init: false, mask: false },
      },
    ],
  }));
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, (_, i) =>
    fakeFrame({ projectId: project, ...make(i) }),
  );
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(count);
  });
  return { gallery, project, ...one };
};

describe('carrying frames', () => {
  const targets = (root: ParentNode): HTMLElement[] => [
    ...root.querySelectorAll<HTMLElement>('.c-drop-zone__target'),
  ];

  it('carries a tile, or the whole selection when the tile is in it, to the references zone', async () => {
    const { gallery, root } = await setup(4);
    const [a, b, c] = gallery.frames as [Frame, Frame, Frame];

    const alone = carryFromTile(tileOf(root, a));
    await until(() => {
      expect(targets(root).map((target) => target.textContent)).toContain(
        `${w().web.widgets.cParamsPanel.refs.addZone}${w().web.features.compose.chip.image(1)}`,
      );
    });
    const refs = targets(root).find((target) =>
      target.textContent.startsWith('Додати в референси'),
    );
    alone.over(refs ?? null);
    alone.release();
    await until(() => {
      expect(root.querySelectorAll('.c-refs-zone [data-testid="ref-circle"]')).toHaveLength(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    click(tileOf(root, b));
    click(tileOf(root, c), { ctrlKey: true });
    const many = carryFromTile(tileOf(root, c));
    await until(() => {
      expect(targets(root).length).toBeGreaterThan(0);
    });
    many.over(
      targets(root).find((target) => target.textContent.startsWith('Додати в референси')) ?? null,
    );
    many.release();
    await until(() => {
      expect(root.querySelectorAll('.c-refs-zone [data-testid="ref-circle"]')).toHaveLength(3);
    });
  });

  it('puts the prompt of a tile carried onto the prompt field into it', async () => {
    const { gallery, root } = await setup(2, (i) => ({ prompt: `a fox ${String(i)}` }));
    const carry = carryFromTile(tileOf(root, gallery.at(1)));
    await until(() => {
      expect(targets(root).map((target) => target.textContent)).toContain(
        w().web.widgets.cParamsPanel.pastePrompt,
      );
    });
    carry.over(
      targets(root).find(
        (target) => target.textContent === w().web.widgets.cParamsPanel.pastePrompt,
      ) ?? null,
    );
    carry.release();
    await until(() => {
      expect(
        root.querySelector<HTMLTextAreaElement>(
          `textarea[placeholder="${w().web.widgets.cParamsPanel.promptPlaceholder}"]`,
        )?.value,
      ).toBe('a fox 1');
    });
  });

  it('leaves the selection and the click alone when the carry is let go over empty space', async () => {
    const { gallery, root, frames } = await setup(3);
    const [a, b] = gallery.frames as [Frame, Frame];
    click(tileOf(root, a));
    click(tileOf(root, b), { ctrlKey: true });
    const carry = carryFromTile(tileOf(root, b));
    carry.over(tileOf(root, a));
    carry.release();
    // the release's own click: a mouse click (`detail` 1), which the carry swallows
    click(tileOf(root, a), { detail: 1 });
    expect(frames.selected).toEqual([a.id, b.id]);
  });

  it('Esc ends the carry and keeps the selection', async () => {
    const { gallery, root, frames } = await setup(3);
    const [a, b] = gallery.frames as [Frame, Frame];
    click(tileOf(root, a));
    click(tileOf(root, b), { ctrlKey: true });
    const carry = carryFromTile(tileOf(root, b));
    press('Escape');
    carry.release();
    expect(frames.selected).toEqual([a.id, b.id]);
  });

  it('moves a tile carried onto another project row there', async () => {
    const world = fakeProjectsStudio();
    const one = await mountGallery(world.studio, `/p/${world.banner.id}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root).length).toBeGreaterThan(0);
    });
    const tile = tilesOf(one.root)[0];
    if (tile === undefined) {
      throw new Error('no tile');
    }
    const carry = carryFromTile(tile);
    const row = need(one.root, `[data-project-id="${world.poster.id}"]`);
    carry.over(row);
    carry.release();
    await until(() => {
      expect(world.gallery.calls.move).toHaveLength(1);
    });
    expect(world.gallery.calls.move[0]?.projectId).toBe(world.poster.id);

    // the project the gallery shows takes no carried frame: the drop sends no request
    const own = carryFromTile(tilesOf(one.root)[0] ?? tile);
    own.over(need(one.root, `[data-project-id="${world.banner.id}"]`));
    own.release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(world.gallery.calls.move).toHaveLength(1);
  });

  it('a handed drag coming back takes the copy cursor over a project row and its drop moves the frames', async () => {
    Reflect.set(window, 'onartShell', {
      startDrag: () => new Promise<never>(() => undefined),
      reveal: () => Promise.resolve({ ok: true }),
      pickFolder: () => Promise.resolve(null),
    });
    const world = fakeProjectsStudio();
    const one = await mountGallery(world.studio, `/p/${world.banner.id}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root).length).toBeGreaterThan(0);
    });
    const tile = tilesOf(one.root)[0];
    if (tile === undefined) {
      throw new Error('no tile');
    }
    carryFromTile(tile).leave();
    const dragEvent = (type: string): DragEvent => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', {
        value: { types: ['Files'], dropEffect: 'move' },
      });
      return event as DragEvent;
    };
    const row = need(one.root, `[data-project-id="${world.poster.id}"]`);
    const over = dragEvent('dragover');
    row.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(over.dataTransfer?.dropEffect).toBe('copy');
    row.dispatchEvent(dragEvent('drop'));
    await until(() => {
      expect(world.gallery.calls.move).toHaveLength(1);
    });
    expect(world.gallery.calls.move[0]?.projectId).toBe(world.poster.id);
    Reflect.deleteProperty(window, 'onartShell');
  });
});
