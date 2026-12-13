import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { noteOf, turnFor } from '../testing/agent-feed.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { click, mountGallery, need, stubScrollArea, tilesOf } from './gallery-harness.ts';

import type { FakeGallery } from '../testing/fake-gallery.ts';
import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';
import { until } from '../testing/until.ts';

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

// the view switch: «Показати рядами» in the flat gallery, «Показати плитками» once grouped
const groupToggle = (root: ParentNode): HTMLElement =>
  need(root, '[aria-label="Показати рядами"], [aria-label="Показати плитками"]');

describe('the agent’s notes', () => {
  const grouped = async (gallery: FakeGallery, root: HTMLElement): Promise<void> => {
    click(groupToggle(root));
    await until(() => {
      expect(root.querySelector('[data-testid="note"]')).not.toBeNull();
    });
  };

  it('a note’s thumbnail opens its frame', async () => {
    const { gallery, root, intents } = await setup(3);
    const named = [gallery.at(0), gallery.at(2)];
    gallery.turns = [
      turnFor(gallery.frames, 'agent:claude', [
        noteOf(1, 'Picked two.\nThe third is soft.', named),
      ]),
    ];
    await grouped(gallery, root);
    const thumbs = [
      ...need(root, '[data-testid="note"]').querySelectorAll<HTMLElement>(
        '[data-testid="note-thumb"]',
      ),
    ];
    thumbs[1]?.click();
    expect(intents).toContainEqual({ kind: 'open', id: named[1]?.id, card: true });
  });
});

describe('a new note', () => {
  const post = (
    gallery: FakeGallery,
    frames: Frame[],
    author = 'agent:claude',
    projectId?: string,
  ): void => {
    gallery.postNote(
      { ...noteOf(7, 'Fresh from the CLI.', frames), author: author as never },
      frames[0]?.turnId,
      projectId,
    );
  };

  it('the toast’s «Показати» turns grouping on', async () => {
    const { gallery } = await setup(2);
    gallery.turns = [turnFor(gallery.frames, 'agent:claude')];
    post(gallery, gallery.frames);
    await until(() => {
      expect(document.querySelector('.c-toast__undo')).not.toBeNull();
    });
    document.querySelector<HTMLElement>('.c-toast__undo')?.click();
    await until(() => {
      expect(JSON.parse(localStorage.getItem('onart.gallery') ?? '{}')).toMatchObject({
        grouped: true,
      });
    });
  });
});

describe('the author filter: the hand «Мої» and the terminal «Агент»', () => {
  const authors = (root: ParentNode): HTMLElement[] => [
    ...root.querySelectorAll<HTMLElement>('.c-gallery-toolbar__author button'),
  ];
  const pick = (root: ParentNode, label: string): void => {
    const found = authors(root).find((item) => item.getAttribute('aria-label') === label);
    if (found === undefined) {
      throw new Error(`no ${label}`);
    }
    found.click();
  };

  it('asks frames.list for the agent’s frames only, and for the user’s', async () => {
    const { gallery, root, project } = await setup(3, (i) =>
      i === 0 ? { author: 'agent:claude' } : {},
    );
    // a press on a lit segment puts it out: «Мої» out leaves the agent’s frames
    pick(root, 'Мої');
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    expect(gallery.calls.framesList).toContainEqual({
      projectId: project,
      author: 'agent',
      vote: 'not-dislike',
      limit: 100,
    });
    // a press on the unlit segment lights it: every frame
    pick(root, 'Мої');
    await until(() => {
      expect(tilesOf(root)).toHaveLength(3);
    });
    // and «Агент» out leaves the user’s
    pick(root, 'Агент');
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    expect(gallery.calls.framesList).toContainEqual({
      projectId: project,
      author: 'user',
      vote: 'not-dislike',
      limit: 100,
    });
  });

  it('asks turns.list the same, so the groups and their notes follow', async () => {
    const { gallery, root, project } = await setup(2, (i) =>
      i === 0 ? { author: 'agent:claude' } : {},
    );
    gallery.turns = [
      turnFor(gallery.frames.slice(0, 1), 'agent:claude', [noteOf(1, 'Claude’s note.')]),
      turnFor(gallery.frames.slice(1), 'user'),
    ];
    click(groupToggle(root));
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(2);
    });
    pick(root, 'Мої');
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(1);
    });
    expect(gallery.calls.turnsList).toContainEqual({
      projectId: project,
      author: 'agent',
      limit: 20,
    });
    pick(root, 'Мої');
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(2);
    });
    pick(root, 'Агент');
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(1);
    });
  });

  it('stays while a choice is in force, so the way back is there', async () => {
    // only the agent’s frames are listed, so the project shows one author: the choice alone keeps the filter drawn
    localStorage.setItem('onart.gallery', JSON.stringify({ author: 'agent' }));
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [fakeFrame({ projectId: project, author: 'agent:claude' })];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root)).toHaveLength(1);
    });
    expect(authors(one.root)).toHaveLength(2);
  });

  it('is remembered with the rest of the view', async () => {
    const { root } = await setup(2, (i) => (i === 0 ? { author: 'agent:claude' } : {}));
    await until(() => {
      expect(authors(root)).toHaveLength(2);
    });
    pick(root, 'Мої');
    await until(() => {
      expect(JSON.parse(localStorage.getItem('onart.gallery') ?? '{}')).toMatchObject({
        author: 'agent',
      });
    });
  });
});
