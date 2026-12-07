/** The shared setup of the downloads tests: the mounted scene and the popover's handles. */
import { expect } from 'vitest';

import { setHost } from '../testing/host.ts';
import { until } from '../testing/until.ts';
import { click, installMountedHooks, mountGallery, need } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

/** The apps the test mounted, cleaned after it. */
const mounted: MountedGallery[] = [];

/** What a scene must hold for the harness: the open project and the fake studio (`testing/downloads-studio.ts` `makeDownloadsScene` is one). */
export interface DownloadsScene {
  project: string;
  queue: { gallery: { studio: Parameters<typeof mountGallery>[0] } };
}

/** Registers the hooks every downloads test needs (call it once at the top of the test file): a scroll area stub before each test, the mounted apps, toasts, globals and the host cleaned after it. */
export function installDownloadsHooks(): void {
  installMountedHooks(mounted, () => {
    setHost('localhost');
  });
}

/** One MiB and one GiB, in bytes. */
export const MIB = 1024 ** 2;
export const GIB = 1024 ** 3;

/** The scene mounted on its open project, whatever the bar has drawn so far. */
export async function mountScene<S extends DownloadsScene>(scene: S) {
  const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
  mounted.push(one);
  return { ...scene, ...one };
}

/** The scene mounted on its open project, the downloads icon drawn. */
export async function openScene<S extends DownloadsScene>(scene: S) {
  const one = await mountScene(scene);
  await until(() => {
    expect(one.root.querySelector('[data-testid="downloads-trigger"]')).not.toBeNull();
  });
  return one;
}

/** The downloads icon in `root`. */
export const trigger = (root: ParentNode): HTMLElement =>
  need(root, '[data-testid="downloads-trigger"]');

/** The overall percent beside the icon, or undefined while none is drawn. */
export const percentOf = (root: ParentNode): string | undefined =>
  root.querySelector('[data-testid="downloads-percent"]')?.textContent.trim();

/** Opens the popover by a click on the icon and waits for it. */
export async function openPopover(root: ParentNode): Promise<HTMLElement> {
  click(trigger(root));
  await until(() => {
    expect(document.body.querySelector('[data-testid="downloads-popover"]')).not.toBeNull();
  });
  return need(document.body, '[data-testid="downloads-popover"]');
}
