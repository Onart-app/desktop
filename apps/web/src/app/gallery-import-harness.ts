import { vi } from 'vitest';

import { mountGallery, need } from './gallery-harness.ts';

import type { GalleryStudio, MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';

/** What the page tests need of a fake gallery (`makeFakeGallery()` in the test, which may reach the fakes). */
export interface OpenableGallery {
  frames: Frame[];
  studio: GalleryStudio & { projects: { id: string }[] };
  calls: { import: { names: string[] }[] };
}

/** A picture file of `size` bytes (the bytes themselves are not allocated). */
export const picture = (name: string, type = 'image/png', size = 10): File => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

/** Opens the SPA on `gallery`, whose first project then holds `frames`, at `path` (the project by default). */
export async function openGallery<G extends OpenableGallery>(
  mounted: MountedGallery[],
  gallery: G,
  frames: Frame[] = [],
  path?: (project: string) => string,
) {
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = frames.map((frame) => ({ ...frame, projectId: project }) as Frame);
  const one = await mountGallery(gallery.studio, path?.(project) ?? `/p/${project}`);
  mounted.push(one);
  return { gallery, project, ...one };
}

/** The text of the toasts on screen. */
export const toastText = (): string => document.querySelector('.c-toast-host')?.textContent ?? '';

/** The «Додати зображення» door (the corner square, or the empty state's button), when the gallery draws it. */
export const addDoor = (root: ParentNode): HTMLElement | null =>
  root.querySelector<HTMLElement>('[data-add-door]');

/** What the file dialog gives back: the page's hidden input gets `files` and fires `change`. */
export function pick(files: File[]): void {
  // the gallery's own input sits on the body; the references zone has one of its own inside the panel
  const input = need(document, 'body > input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
}

/** A `paste` event on `target` carrying `files`. */
export function paste(files: File[], target: EventTarget = document.body): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { files, types: files.length > 0 ? ['Files'] : [] },
  });
  target.dispatchEvent(event);
  return event;
}

/** The names of the files each `frames.import` call carried. */
export const imports = (gallery: OpenableGallery): string[][] =>
  gallery.calls.import.map((call) => call.names);

/** A drag event of `type` over the window with a fake `DataTransfer` of the given `types` (and files). */
function dragOf(type: string, types: string[], files: File[] = []): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { types, files, dropEffect: 'none', getData: () => '' },
  });
  return event;
}

/** A drag of files from the disk. */
export const fileDrag = (type: string, files: File[] = []): Event => dragOf(type, ['Files'], files);

/** What every test of these files sets up and takes down: the file dialog cannot open here. */
export function stubFileDialog(): void {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
}

/** Removes the dialog input the page made. */
export function removeFileDialog(): void {
  document.querySelectorAll('input[type="file"]').forEach((one) => {
    one.remove();
  });
}
