/** The shared setup of the memory tests: the mounted scene, the pill's and the window's handles. */
import { expect, vi } from 'vitest';

import { until } from '../testing/until.ts';
import { click, installMountedHooks, mountGallery, need } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

/** The apps the test mounted, cleaned after it. */
const mounted: MountedGallery[] = [];

/** What a scene must hold for the harness: the open project and the fake studio (`testing/queue-scene.ts` `makeQueueScene` is one). */
export interface MemoryScene {
  project: string;
  queue: {
    gallery: {
      studio: Parameters<typeof mountGallery>[0] & { status: { queue: Record<string, unknown> } };
    };
  };
}

/** Registers the hooks every memory test needs (call it once at the top of the test file): a scroll area stub before each test, the mounted apps, toasts, timers and globals cleaned after it. */
export function installMemoryHooks(): void {
  installMountedHooks(mounted, () => {
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });
}

/** The scene (its memory and queue already set) mounted on its open project, the memory pill drawn. */
export async function openScene<S extends MemoryScene>(scene: S) {
  const { studio } = scene.queue.gallery;
  const one = await mountGallery(studio, `/p/${scene.project}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelector('[data-testid="memory-trigger"]')).not.toBeNull();
  });
  return { ...scene, ...one };
}

/** The pill's trigger. */
export const trigger = (root: ParentNode): HTMLElement =>
  need(root, '[data-testid="memory-trigger"]');

/** The window's content in the body (it floats there), or null while closed. */
const windowOf = (): HTMLElement | null =>
  document.body.querySelector<HTMLElement>('[data-testid="memory-popover"]');

/** Opens the window by a click on the pill and waits for it. */
export async function openWindow(root: HTMLElement): Promise<void> {
  click(trigger(root));
  await until(() => {
    expect(windowOf()).not.toBeNull();
  });
}
