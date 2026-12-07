import { afterEach, beforeEach, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';

import { until } from '../testing/until.ts';
import { useFrameStore } from '../entities/frame/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { useGalleryView } from '../widgets/c-gallery/index.ts';
import { createStudioApp } from './create-studio-app.ts';

import type { FrameIntent } from '../entities/frame/index.ts';
import type { StudioClient } from '../shared/api/index.ts';
import type { Frame, TurnListItem } from '@onart/contracts';
import type { Router } from 'vue-router';

/** A ResizeObserver that reports one fixed size as soon as it observes, like a browser's first callback. */
class FixedResizeObserver {
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element): void {
    this.callback(
      [{ target, contentRect: { width: 1000, height: 600 } } as unknown as ResizeObserverEntry],
      this,
    );
  }
  unobserve(): void {
    // nothing is watched twice
  }
  disconnect(): void {
    // nothing to release
  }
}

/** The tile size the gallery's tests lay their frames out at: three rows of the 1000 × 600 px scroll area, below the slider's default. */
const TEST_ROW_HEIGHT = 200;

/** Gives the gallery a scroll area of 1000 × 600 px (happy-dom has no layout). Undo with `vi.unstubAllGlobals()`. */
export function stubScrollArea(): void {
  vi.stubGlobal('ResizeObserver', FixedResizeObserver);
}

/**
 * Registers the hooks of a harness that mounts scenes (call it once at the top of the test file): a scroll area stub before each
 * test; after it the apps in `mounted` cleaned, the toasts, globals and storage cleared, then the harness's own `after`.
 */
export function installMountedHooks(mounted: MountedGallery[], after: () => void): void {
  beforeEach(() => {
    stubScrollArea();
  });
  afterEach(() => {
    for (const one of mounted.splice(0).reverse()) {
      one.cleanup();
    }
    clearToasts();
    vi.unstubAllGlobals();
    localStorage.clear();
    after();
  });
}

/** A mounted SPA: its root, its router, the frame store (selection and intents) and the intents the page heard. */
export interface MountedGallery {
  root: HTMLElement;
  router: Router;
  frames: ReturnType<typeof useFrameStore>;
  intents: FrameIntent[];
  cleanup: () => void;
}

/** What `mountGallery` needs from a fake studio. */
export interface GalleryStudio {
  client: StudioClient;
  /** How many times the event stream has been opened. */
  eventCalls: readonly unknown[];
}

/** Mounts the whole SPA on the fake studio at `path` (`/p/<projectId>`, `/favorites`), the event stream started. */
export async function mountGallery(studio: GalleryStudio, path: string): Promise<MountedGallery> {
  const history = createMemoryHistory();
  history.push(path);
  const built = createStudioApp({ client: studio.client, history, retryDelay: () => 5 });
  const root = document.createElement('div');
  document.body.append(root);
  useGalleryView(built.app.config.globalProperties.$pinia).rowHeight = TEST_ROW_HEIGHT;
  built.app.mount(root);
  const stop = built.start();
  const router: Router = built.app.config.globalProperties.$router;
  const frames = useFrameStore(built.app.config.globalProperties.$pinia);
  const intents: FrameIntent[] = [];
  const unlisten = frames.onIntent((intent) => intents.push(intent));
  await until(() => {
    if (studio.eventCalls.length !== 1) {
      throw new Error('the event stream is not open yet');
    }
  });
  return {
    root,
    router,
    frames,
    intents,
    cleanup: () => {
      unlisten();
      stop();
      built.app.unmount();
      built.queryClient.clear();
      root.remove();
    },
  };
}

/** Every tile in the DOM (frames and pending jobs). */
export const tilesOf = (root: ParentNode): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>('[data-tile-key]'),
];

/** The tile of `frame`; fails when it is not in the DOM. */
export function tileOf(root: ParentNode, frame: Frame): HTMLElement {
  const tile = tilesOf(root).find((el) => el.dataset.tileKey?.endsWith(frame.id) === true);
  if (tile === undefined) {
    throw new Error(`no tile for ${frame.id}`);
  }
  return tile;
}

/** The element the selector finds, or a failure that names it. */
export function need(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (found === null) {
    throw new Error(`nothing matches ${selector}`);
  }
  return found;
}

/** A click, bubbling, with modifier keys. */
export function click(el: Element, init: MouseEventInit = {}): void {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
}

/**
 * A key press, bubbling. On the window by default, as when focus is on the page; pass `document.activeElement` for the
 * focused element, as a browser sends it (a tile the arrows moved focus to takes the next arrow).
 */
export function press(
  code: string,
  init: KeyboardEventInit = {},
  target: EventTarget = window,
): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true, ...init }));
}

/** One request per `size` frames, each with its own id (the first frame's, as `trn_…`; the frames take it as their `turnId`), so the grouped view has several groups. */
export const turnsOf = (frames: Frame[], size: number): TurnListItem[] => {
  const items: TurnListItem[] = [];
  for (let at = 0; at < frames.length; at += size) {
    const part = frames.slice(at, at + size);
    const turnId = `trn_${(part[0]?.id ?? '').slice(4)}` as const;
    for (const f of part) {
      f.turnId = turnId;
    }
    items.push({
      turn: {
        id: turnId,
        kind: 'generate',
        author: 'agent:claude',
        createdAt: new Date(2026, 9, 17, 14, 32).toISOString(),
        prompt: `request ${String(at / size)}`,
        profile: 'standard',
        model: 'stub',
        mode: 'txt2img',
        count: part.length,
      },
      frames: part.map((f) => ({
        id: f.id,
        status: f.status,
        ...(f.vote === undefined ? {} : { vote: f.vote }),
        comment: f.comment ?? null,
        width: f.width,
        height: f.height,
      })),
      jobs: [],
      notes: [],
    } as unknown as TurnListItem);
  }
  return items;
};

/** Scrolls the gallery to `top` px. */
export function scrollTo(root: ParentNode, top: number): void {
  const scroller = need(root, '.c-gallery__scroll');
  scroller.scrollTop = top;
  scroller.dispatchEvent(new Event('scroll'));
}
