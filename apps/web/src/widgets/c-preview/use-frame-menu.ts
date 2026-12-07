import { nextTick, ref } from 'vue';

import { useCollectionView, useMenuAsk } from '../../features/frame-actions/index.ts';

import type { FrameId } from '@onart/contracts';
import type { MenuAsk } from '../../features/frame-actions/index.ts';

/** What the viewer's menu reads of it. */
export interface FrameMenuSource {
  /** The open frame's id, once its record is in. */
  frameId: () => FrameId | undefined;
}

/**
 * The right-click menu on the image (the gallery's menu for this one frame): whether it is open, where, and whether a finger opened it;
 * the second menus of «Збільшити…» (`upscale`, opened by `upscaleOpen`) and «Той самий кадр на іншій моделі» (`otherModel`), and the collection rows that open a list from it («До добірки…») or leave one («Прибрати з добірки»; the gallery's list and
 * acts for the open frame, with no key).
 */
export function useFrameMenu({ frameId }: FrameMenuSource) {
  const open = ref(false);
  const point = ref({ x: 0, y: 0 });
  const byTouch = ref(false);
  const collect = useCollectionView();
  const upscale = useMenuAsk();
  const otherModel = useMenuAsk();

  function openAt(at: { x: number; y: number }, touch = false): void {
    byTouch.value = touch;
    point.value = at;
    open.value = true;
  }

  function openFromEvent(event: MouseEvent): void {
    openAt({ x: event.clientX, y: event.clientY });
  }

  /** «До добірки…»: the list opens where the menu was, one tick after it has closed itself. */
  function collectOpen(): void {
    const id = frameId();
    if (id !== undefined) {
      void nextTick().then(() => {
        collect.ask([id], point.value, byTouch.value);
      });
    }
  }

  /** «Прибрати з добірки»: the open frame leaves the collection that is open (and stays everywhere else). */
  function collectOut(): void {
    const id = frameId();
    if (id !== undefined) {
      collect.uncollect([id]);
    }
  }

  /** A row's second menu opens where the frame menu was (one tick after it has closed), or under `anchor` (the row's «⋯»). */
  const secondMenuOpen =
    (second: MenuAsk) =>
    (anchor?: HTMLElement | null): void => {
      const id = frameId();
      if (id !== undefined) {
        void nextTick().then(() => {
          const hung = anchor ?? undefined;
          second.ask([id], hung ?? point.value, hung === undefined ? byTouch.value : false);
        });
      }
    };
  /** «Збільшити…»: its second menu. */
  const upscaleOpen = secondMenuOpen(upscale);
  /** «Той самий кадр на іншій моделі»: its models. */
  const otherModelOpen = secondMenuOpen(otherModel);

  return {
    open,
    point,
    byTouch,
    openAt,
    openFromEvent,
    collect,
    collectOpen,
    collectOut,
    upscale,
    upscaleOpen,
    otherModel,
    otherModelOpen,
  };
}
