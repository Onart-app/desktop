import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { click, mountGallery, need, press, stubScrollArea, tileOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import { until } from '../testing/until.ts';

/** «Відновити» asks where to every time: waits for the question and says yes. */
async function confirmRestore(): Promise<void> {
  const question = await until(() => need(document.body, '[role="alertdialog"]'));
  expect(question.textContent).toContain(
    w().web.features.frameActions.placeQuestion(w().common.restore, 1),
  );
  click(need(question, '[data-testid="confirm-action"]'));
}

/**
 * The trash view's finer points: the can-with-a-cross icon in the danger ink, the key U, and «Відновити»
 * that stays on a tile on a touch screen. The view itself is in `trash-view.test.ts`.
 */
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
  (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(
    'http://localhost:3000/',
  );
});

/** Two trashed frames and an active one, opened on `path`. */
async function open(path: '/trash' | 'project') {
  const gallery = makeFakeGallery();
  const first = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = [
    fakeFrame({ projectId: first, status: 'trashed', prompt: 'trashed-a' }),
    fakeFrame({ projectId: first, status: 'trashed', prompt: 'trashed-b' }),
    fakeFrame({ projectId: first, status: 'active', prompt: 'active-a' }),
  ];
  const one = await mountGallery(gallery.studio, path === '/trash' ? path : `/p/${first}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelectorAll('[data-tile-key]')).toHaveLength(path === '/trash' ? 2 : 1);
  });
  return { gallery, ...one };
}

const hover = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('mouseenter'));
};

describe('the trash view: icon, key and touch', () => {
  it('puts the hovered frame back on U after the question, and does nothing on U in a project', async () => {
    const trash = await open('/trash');
    hover(tileOf(trash.root, trash.gallery.at(0)));
    press('KeyU');
    await confirmRestore();
    await until(() => {
      expect(trash.gallery.calls.restore).toEqual([[trash.gallery.at(0).id]]);
    });

    const project = await open('project');
    hover(tileOf(project.root, project.gallery.at(2)));
    press('KeyU');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(project.gallery.calls.restore).toEqual([]);
  });
});
