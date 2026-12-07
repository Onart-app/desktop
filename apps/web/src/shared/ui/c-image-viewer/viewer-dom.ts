import { w } from '../../i18n/index.ts';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, vi } from 'vitest';
import { nextTick } from 'vue';

import CImageViewer from './index.vue';

import type { ViewerImage } from './viewer-image.ts';
import type { VueWrapper } from '@vue/test-utils';

/** An `Image` the viewer asked the browser to load (its size probes), with the means to answer it. */
interface Loading {
  url: string;
  image: FakeImage;
}
let loading: Loading[] = [];

/** Stands in for `Image`: it never loads by itself, a test answers with `loaded` or `broken`. */
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  set src(url: string) {
    loading.push({ url, image: this });
  }
}

/** The browser says `url` is a picture of this size. */
export function loaded(url: string, width: number, height: number): void {
  for (const { url: asked, image } of loading) {
    if (asked === url) {
      image.naturalWidth = width;
      image.naturalHeight = height;
      image.onload?.();
    }
  }
}

/** The browser cannot load `url`. */
export function broken(url: string): void {
  for (const { url: asked, image } of loading) {
    if (asked === url) {
      image.onerror?.();
    }
  }
}

const wrappers: VueWrapper[] = [];

/** Registers the hooks of a viewer-test file: the fake `Image`, and a clean page after each test. */
export function setupViewer(): void {
  beforeEach(() => {
    loading = [];
    vi.stubGlobal('Image', FakeImage);
  });
  afterEach(() => {
    for (const wrapper of wrappers.splice(0)) {
      wrapper.unmount();
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });
}

/** Four pictures, each with a 256 px stand-in. */
export const IMAGES: ViewerImage[] = Array.from({ length: 4 }, (_, n) => ({
  src: `/hub/images/${String(n)}`,
  standIn: `/hub/images/${String(n)}?w=256`,
  label: `${w().web.shared.ui.frame} ${String(n + 1)}`,
}));

/** What `open` takes. */
export interface Options {
  images?: ViewerImage[];
  index?: number;
  phone?: boolean;
}

/** Mounts the viewer (stub its view first, `stubView` of `testing/stub-view.ts`) with `v-model:index` wired. */
export async function open({ images = IMAGES, index = 0, phone = false }: Options = {}) {
  const wrapper = mount(CImageViewer, {
    props: {
      images,
      title: 'Qwen Gallery',
      index,
      phone,
      'onUpdate:index': (next: number) => wrapper.setProps({ index: next }),
    },
    attachTo: document.body,
  });
  wrappers.push(wrapper);
  await nextTick();
  await nextTick();
  return { wrapper };
}

/** The element with this test id. */
export const find = (wrapper: VueWrapper, id: string) => wrapper.find(`[data-testid="${id}"]`);

/** A custom property of the viewer's picture box (`--zoom-s`, `--picture-w` …) as a number. */
export const style = (wrapper: VueWrapper, name: string): number =>
  Number.parseFloat(
    (find(wrapper, 'viewer-picture').element as HTMLElement).style.getPropertyValue(name),
  );

/** The counter, «3 / 8». */
export const count = (wrapper: VueWrapper): string => find(wrapper, 'viewer-count').text();

/** A keydown on whatever has the focus, as the browser sends it. */
export function press(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  // an arrow's `key` is its name (the viewer's steps read it, as a browser sends it); every other key reads its `code`
  const key = code.startsWith('Arrow') ? code : '';
  const event = new KeyboardEvent('keydown', {
    code,
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

/** A wheel event on `target` (happy-dom's has no modifiers or deltas, so it is a `MouseEvent` carrying them). */
export function wheel(target: Element, deltaY: number, ctrlKey = false): WheelEvent {
  const event = new MouseEvent('wheel', { bubbles: true, cancelable: true, ctrlKey });
  Object.defineProperties(event, {
    deltaX: { value: 0 },
    deltaY: { value: deltaY },
    deltaMode: { value: 0 },
  });
  target.dispatchEvent(event);
  return event as WheelEvent;
}

/** Both pictures of image `n` are known: a 256 px stand-in and a 2400 × 1600 original. */
export async function know(n: number): Promise<void> {
  loaded(`/hub/images/${String(n)}?w=256`, 256, 171);
  loaded(`/hub/images/${String(n)}`, 2400, 1600);
  await flushPromises();
}

/** A pointer event of a finger, `t` ms into the test. */
export function finger(
  target: Element,
  type: string,
  at: { x: number; y: number },
  init: { t: number; id?: number },
): void {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: init.id ?? 1,
    pointerType: 'touch',
    clientX: at.x,
    clientY: at.y,
  });
  Object.defineProperty(event, 'timeStamp', { value: init.t });
  target.dispatchEvent(event);
}
