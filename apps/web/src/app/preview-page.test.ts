import { createMemoryHistory } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useFrameStore } from '../entities/frame/index.ts';
import { PHONE_QUERY } from '../shared/lib/index.ts';
import { makeFakeStudio } from '../testing/fake-studio.ts';
import { frameFixture } from '../testing/fixtures.ts';
import { createStudioApp } from './create-studio-app.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { FakeStudio } from '../testing/fake-studio.ts';
import type { FrameId } from '@onart/contracts';
import type { Pinia } from 'pinia';
import type { Router } from 'vue-router';
import { until } from '../testing/until.ts';

const FRAME = 'frm_0000000001' as FrameId;
const OTHER = 'frm_0000000002' as FrameId;

const frame = (id: FrameId) =>
  frameFixture(id, { prompt: `prompt of ${id}`, promptResolved: `prompt of ${id}` });

const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.unstubAllGlobals();
  localStorage.clear();
});

interface Mounted {
  root: HTMLElement;
  router: Router;
  pinia: Pinia;
}

const mountStudio = (studio: FakeStudio, path: string): Mounted => {
  const client = {
    ...studio.client,
    frames: {
      ...studio.client.frames,
      get: ({ id }: { id: FrameId }) => Promise.resolve(frame(id)),
    },
    models: { ...studio.client.models, list: () => Promise.resolve([]) },
  } as unknown as StudioClient;
  const history = createMemoryHistory();
  history.push(path);
  const built = createStudioApp({ client, history, retryDelay: () => 5 });
  const root = document.createElement('div');
  document.body.append(root);
  built.app.mount(root);
  const stop = built.start();
  cleanups.push(() => {
    stop();
    built.app.unmount();
    built.queryClient.clear();
    root.remove();
  });
  return {
    root,
    router: built.app.config.globalProperties.$router,
    pinia: built.app.config.globalProperties.$pinia,
  };
};

const dialog = (root: HTMLElement): HTMLElement | null =>
  root.querySelector('[data-testid="preview"]');

describe('the preview in the studio page', () => {
  it('opens on the frame in the route and keeps the project behind it', async () => {
    const studio = makeFakeStudio();
    const projectId = studio.projects[0]?.id ?? '';
    const { root, router } = mountStudio(studio, `/p/${projectId}?frame=${FRAME}`);
    await until(() => {
      expect(root.querySelector('[data-testid="preview-prompt"]')?.textContent).toContain(
        `prompt of ${FRAME}`,
      );
    });
    expect(router.currentRoute.value.params.projectId).toBe(projectId);
  });

  it('takes Ctrl+F as a dead key while it is open, so the gallery’s search does not open behind it', async () => {
    const studio = makeFakeStudio();
    const projectId = studio.projects[0]?.id ?? '';
    // a project with a frame: an empty one has nothing to search and opens no field
    studio.frames.push({ projectId });
    const { root } = mountStudio(studio, `/p/${projectId}?frame=${FRAME}`);
    await until(() => {
      expect(dialog(root)).not.toBeNull();
    });
    const press = () =>
      new KeyboardEvent('keydown', {
        code: 'KeyF',
        key: 'f',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
    const behind = press();
    document.body.dispatchEvent(behind);
    expect(behind.defaultPrevented).toBe(true);
    expect(root.querySelector('[data-testid="gallery-search"]')).toBeNull();

    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Escape', bubbles: true, cancelable: true }),
    );
    await until(() => {
      expect(dialog(root)).toBeNull();
    });
    document.body.dispatchEvent(press());
    await until(() => {
      expect(root.querySelector('[data-testid="gallery-search"]')).not.toBeNull();
    });
  });

  it('closes on Esc by leaving only the frame out of the route', async () => {
    const studio = makeFakeStudio();
    const projectId = studio.projects[0]?.id ?? '';
    const { root, router } = mountStudio(studio, `/p/${projectId}?frame=${FRAME}`);
    await until(() => {
      expect(dialog(root)).not.toBeNull();
    });
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Escape', bubbles: true, cancelable: true }),
    );
    await until(() => {
      expect(dialog(root)).toBeNull();
    });
    expect(router.currentRoute.value.query).toEqual({});
    expect(router.currentRoute.value.params.projectId).toBe(projectId);
  });

  it('opens when the gallery asks, a step replaces the entry and Back closes it', async () => {
    const studio = makeFakeStudio();
    const projectId = studio.projects[0]?.id ?? '';
    const { root, router, pinia } = mountStudio(studio, `/p/${projectId}`);
    await until(() => {
      expect(root.querySelector('.p-studio')).not.toBeNull();
    });
    expect(dialog(root)).toBeNull();
    const frames = useFrameStore(pinia);
    frames.emit({ kind: 'open', id: FRAME });
    await until(() => {
      expect(router.currentRoute.value.query.frame).toBe(FRAME);
    });
    await until(() => {
      expect(dialog(root)).not.toBeNull();
    });
    frames.emit({ kind: 'open', id: OTHER });
    await until(() => {
      expect(router.currentRoute.value.query.frame).toBe(OTHER);
    });
    router.back();
    await until(() => {
      expect(dialog(root)).toBeNull();
    });
    expect(router.currentRoute.value.query).toEqual({});
  });
});

describe('the info sheet of the phone preview, in the route', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === PHONE_QUERY,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });

  const infoButton = (root: HTMLElement): HTMLElement | null =>
    root.querySelector('button[aria-label="Інформація"]');

  it('is pushed as &info=1, so Back closes the sheet first and the preview second', async () => {
    const studio = makeFakeStudio();
    const projectId = studio.projects[0]?.id ?? '';
    const { root, router } = mountStudio(studio, `/p/${projectId}?frame=${FRAME}`);
    await until(() => {
      expect(infoButton(root)).not.toBeNull();
    });
    infoButton(root)?.click();
    await until(() => {
      expect(router.currentRoute.value.query).toEqual({ frame: FRAME, info: '1' });
    });

    router.back();
    await until(() => {
      expect(router.currentRoute.value.query).toEqual({ frame: FRAME });
    });
    expect(dialog(root)).not.toBeNull();

    router.back();
    await until(() => {
      expect(dialog(root)).toBeNull();
    });
  });

  it('opens the frame and its comment sheet when the gallery asks for the comment of a closed frame', async () => {
    const studio = makeFakeStudio();
    const projectId = studio.projects[0]?.id ?? '';
    const { root, router, pinia } = mountStudio(studio, `/p/${projectId}`);
    await until(() => {
      expect(root.querySelector('.p-studio')).not.toBeNull();
    });
    useFrameStore(pinia).emit({ kind: 'comment', id: FRAME });
    // the frame and the sheet in one route: the sheet's push must not drop the frame the open just asked for
    await until(() => {
      expect(router.currentRoute.value.query).toEqual({ frame: FRAME, info: '1' });
    });
    await until(() => {
      expect(dialog(root)).not.toBeNull();
      expect(document.activeElement).toBe(
        root.querySelector('[data-testid="preview-comment"] textarea'),
      );
    });
  });
});
