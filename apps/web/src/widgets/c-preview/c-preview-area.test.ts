import { flushPromises } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { nextTick, ref } from 'vue';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { CMaskLayer, fakeSurfaces } from '../../shared/ui/index.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { stubView } from '../../testing/stub-view.ts';
import { until } from '../../testing/until.ts';
import { rememberMask } from '../../entities/frame/index.ts';
import { areaDone as done, openArea } from './area-dom.ts';
import { button, mounted, press, toastTexts } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';
import { firePointer, setupZoom, viewOf } from './zoom-dom.ts';

import type { MountOptions } from './test-harness.ts';
import type { ZoomOpened } from './zoom-dom.ts';
import type { Frame, FrameId } from '@onart/contracts';

setupZoom(stubView);

/** The viewer on frame B over a studio whose model has (or has not) the mask mode; the mask layer draws on fakes. */
async function openReady(maskMode: boolean, options: MountOptions = {}) {
  const studio = fakePreviewStudio({ maskMode });
  const opened = await openArea({ studio, frameId: B, order: PREVIEW_IDS }, maskMode, options);
  return { ...opened, calls: studio.calls };
}

/** A whole brush stroke from code (the layer's own `paint`). */
function paint(opened: Pick<ZoomOpened, 'wrapper'>): void {
  const mask = opened.wrapper.findComponent(CMaskLayer).vm as unknown as {
    paint: (stroke: { tool: 'brush'; size: number; points: { x: number; y: number }[] }) => void;
  };
  mask.paint({ tool: 'brush', size: 16, points: [{ x: 100, y: 100 }] });
}

/** Paints a stroke and presses «Готово». */
async function finish(opened: Pick<ZoomOpened, 'wrapper'>) {
  paint(opened);
  await until(() => {
    expect(done(opened).attributes('aria-disabled')).toBeUndefined();
  });
  await done(opened).trigger('click');
}

describe('the area mode', () => {
  it('is refused with its reason where the panel model has no mode for it, and does nothing', async () => {
    const opened = await openReady(false);
    const row = button(opened.wrapper, 'Правити ділянку');
    expect(row.attributes('aria-disabled')).toBe('true');
    await row.trigger('click');
    expect(done(opened).exists()).toBe(false);
    // the key is taken and does nothing
    expect(press('KeyE', { shiftKey: true }).defaultPrevented).toBe(true);
    await nextTick();
    expect(done(opened).exists()).toBe(false);
    // asked by the gallery or the panel, it says why
    opened.store.emit({ kind: 'inpaint', id: B, mask: null });
    await nextTick();
    expect(done(opened).exists()).toBe(false);
    expect(toastTexts()).toContain(w().common.noAreaMode);
  });

  it('lets the frame keys rest while it is on, and the zoom keys still work', async () => {
    const opened = await openReady(true);
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    for (const code of ['KeyR', 'KeyT', 'ArrowRight', 'Delete']) {
      expect(press(code).defaultPrevented, code).toBe(true);
    }
    expect(opened.intents).toEqual([]);
    expect(opened.wrapper.emitted('open')).toBeUndefined();
    // B is the brush here, not «Вирізати фон»
    press('KeyB');
    expect(opened.calls.run).not.toHaveBeenCalled();
    expect(press('Equal').defaultPrevented).toBe(true);
  });

  it('opens on a frame when the gallery or the panel asks', async () => {
    const opened = await openReady(true);
    opened.store.emit({ kind: 'inpaint', id: B, mask: null });
    await until(() => {
      expect(done(opened).exists()).toBe(true);
    });
    // another frame: the viewer is asked to show it first
    opened.store.emit({ kind: 'inpaint', id: A, mask: null });
    expect(opened.wrapper.emitted('open')?.at(-1)).toEqual([A]);
  });
});

describe('Esc in the area mode', () => {
  /** The mode is on and the pointer is pressed on the picture, `far` or not moved. */
  async function pressed(far: boolean) {
    const opened = await openReady(true);
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    const view = viewOf(opened).element;
    firePointer(view, 'pointerdown', { x: 500, y: 300 });
    await nextTick();
    if (far) {
      firePointer(view, 'pointermove', { x: 560, y: 340 });
    }
    return opened;
  }

  for (const far of [false, true]) {
    it(`calls a ${far ? 'moving' : 'still'} press off first and leaves the mode on the second`, async () => {
      const opened = await pressed(far);
      // the press paints from its first pixel
      expect(done(opened).attributes('aria-disabled')).toBeUndefined();
      press('Escape');
      await nextTick();
      // nothing stays painted, the press ended and the mode stays
      expect(done(opened).exists()).toBe(true);
      expect(done(opened).attributes('aria-disabled')).toBe('true');
      press('Escape');
      await nextTick();
      expect(done(opened).exists()).toBe(false);
      expect(opened.wrapper.emitted('close')).toBeUndefined();
    });
  }
});

describe('the doors that open the viewer on a frame in the mode', () => {
  /** A viewer that is shut, over the fake studio; `shown` hands it the frame as the page does once it is asked. */
  async function shut() {
    const studio = fakePreviewStudio({ maskMode: true });
    const surfaces = fakeSurfaces();
    const view = mountPreview(studio.client, null, PREVIEW_IDS, { surfaces });
    mounted.push(view.wrapper);
    useDraftStore().modelId = 'qwen-image-2.1';
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview"]').exists()).toBe(false);
    });
    return { ...view, surfaces, studio };
  }

  it('turns the mode on once the viewer shows the frame the gallery asked for (Shift+E on a tile, the menu row)', async () => {
    const view = await shut();
    view.store.emit({ kind: 'inpaint', id: B, mask: null });
    expect(view.wrapper.emitted('open')?.at(-1)).toEqual([B]);
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(view.wrapper.find('[data-testid="area-done"]').exists()).toBe(true);
    });
  });

  it('turns the mode on when the frame is already in the cache, which answers in the same turn as the new id', async () => {
    const view = await shut();
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-picture"]').exists()).toBe(true);
    });
    await view.wrapper.setProps({ frameId: null });
    view.store.emit({ kind: 'inpaint', id: B, mask: null });
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(view.wrapper.find('[data-testid="area-done"]').exists()).toBe(true);
    });
  });

  it("starts with the draft's mask as the first layer when this page painted it (the panel's right click on the edit toggle)", async () => {
    const view = await shut();
    const asset = 'ast_000000000a' as const;
    rememberMask(asset, new Blob(['mask'], { type: 'image/png' }));
    view.store.emit({ kind: 'inpaint', id: B, mask: { id: asset, width: 1024, height: 1536 } });
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(view.wrapper.find('[data-testid="area-done"]').exists()).toBe(true);
    });
    // the stored file is the layer's first layer
    expect(
      view.surfaces.made.flatMap((one) => one.calls).some((call) => call.startsWith('load:')),
    ).toBe(true);
  });

  it("starts with the studio's copy of a mask this page did not paint (a draft kept through a reload)", async () => {
    const view = await shut();
    const asset = 'ast_000000000b' as const;
    view.store.emit({ kind: 'inpaint', id: B, mask: { id: asset, width: 1024, height: 1536 } });
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(view.wrapper.find('[data-testid="area-done"]').exists()).toBe(true);
    });
    expect(view.surfaces.made.flatMap((one) => one.calls)).toContain(`load:/assets/${asset}`);
  });
});

describe('«Готово»', () => {
  it('uploads the mask as an asset of the project the edit goes to, hands it to the panel with the frame, and closes the viewer', async () => {
    const opened = await openReady(true, {
      scope: { target: ref({ projectId: 'prj_0000000002', threadId: 'thr_1', name: 'P' }) },
    });
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    await finish(opened);
    await until(() => {
      expect(opened.intents.at(-1)).toMatchObject({
        kind: 'masked',
        id: B,
        mask: { id: 'ast_000000000a', width: 1024, height: 1536 },
      });
    });
    expect(opened.calls.upload).toHaveBeenCalledTimes(1);
    expect(opened.calls.upload.mock.calls[0]?.[0].projectId).toBe('prj_0000000002');
    expect(opened.calls.upload.mock.calls[0]?.[0].file.type).toBe('image/png');
    expect(opened.wrapper.emitted('close')).toHaveLength(1);
  });

  it('offers three kinds, the brush paints the one picked, and a remove area goes to the panel as a count with no fix area', async () => {
    const opened = await openReady(true);
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    const kinds = [
      ...document.querySelectorAll<HTMLElement>('[data-testid="area-kinds-well"] button'),
    ];
    expect(kinds).toHaveLength(3);
    // a new mode paints the fix kind; the first button is the remove kind
    expect(opened.wrapper.findComponent(CMaskLayer).props('kind')).toBe('edit');
    kinds[0]?.click();
    await nextTick();
    expect(opened.wrapper.findComponent(CMaskLayer).props('kind')).toBe('remove');
    const layer = opened.wrapper.findComponent(CMaskLayer).vm as unknown as {
      paint: (stroke: {
        tool: 'brush';
        size: number;
        kind: 'remove';
        points: { x: number; y: number }[];
      }) => void;
    };
    layer.paint({ tool: 'brush', size: 16, kind: 'remove', points: [{ x: 100, y: 100 }] });
    await until(() => {
      expect(done(opened).attributes('aria-disabled')).toBeUndefined();
    });
    await done(opened).trigger('click');
    await until(() => {
      expect(opened.intents.at(-1)).toMatchObject({
        kind: 'masked',
        mask: { remove: { areas: 1 }, editless: true },
      });
    });
    expect(opened.intents.at(-1)).not.toHaveProperty('mask.detail');
  });

  it("sends the anonymous session's mask to the frame's own project, as the session has no target", async () => {
    const opened = await openReady(true, {
      scope: { anonymous: ref(true), target: ref(null) },
    });
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    await finish(opened);
    await until(() => {
      expect(opened.intents.at(-1)?.kind).toBe('masked');
    });
    expect(opened.calls.upload.mock.calls[0]?.[0].projectId).toBe(
      opened.studio.frames.get(B)?.projectId,
    );
  });

  it('says so and keeps the strokes when the upload fails', async () => {
    const opened = await openReady(true);
    opened.calls.upload.mockRejectedValueOnce(new Error('offline'));
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    await finish(opened);
    await until(() => {
      expect(toastTexts()).toContain(w().common.areaNotSaved);
    });
    expect(opened.intents).toEqual([]);
    expect(opened.wrapper.emitted('close')).toBeUndefined();
    // the mode and the strokes stay: «Готово» can be pressed again
    expect(done(opened).exists()).toBe(true);
    expect(done(opened).attributes('aria-disabled')).toBeUndefined();
    expect(opened.surfaces.made[0]?.painted).toHaveLength(1);
  });

  it('hands the focus to the prompt when the viewer closes after it, as «Правити» does', async () => {
    const tile = document.createElement('button');
    const prompt = document.createElement('textarea');
    document.body.append(tile, prompt);
    tile.focus();
    const studio = fakePreviewStudio({ maskMode: true });
    const view = mountPreview(studio.client, null, PREVIEW_IDS, { surfaces: fakeSurfaces() });
    mounted.push(view.wrapper);
    useDraftStore().modelId = 'qwen-image-2.1';
    // the parameters panel answers the intent by focusing its prompt
    view.store.onIntent((intent) => {
      if (intent.kind === 'masked') {
        prompt.focus();
      }
    });
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(button(view.wrapper, w().common.editArea).attributes('aria-disabled')).toBeUndefined();
    });
    await button(view.wrapper, 'Правити ділянку').trigger('click');
    await finish(view);
    await until(() => {
      expect(view.wrapper.emitted('close')).toHaveLength(1);
    });
    // the page hears `close` and shuts the viewer
    await view.wrapper.setProps({ frameId: null });
    expect(document.activeElement).toBe(prompt);
    tile.remove();
    prompt.remove();
  });
});

describe('the mode and a card whose main changes', () => {
  /** A card of A (the main) and B (an edit of it) in the viewer on A, A, with the mode on and a stroke painted. */
  async function painting() {
    const studio = fakePreviewStudio({ maskMode: true });
    const { frames } = studio;
    const need = (id: FrameId): Frame => {
      const found = frames.get(id);
      if (found === undefined) {
        throw new Error(`no frame ${id}`);
      }
      return found;
    };
    frames.set(B, { ...need(B), cardId: A, main: false });
    const client = {
      ...studio.client,
      frames: {
        ...studio.client.frames,
        versions: () => Promise.resolve(structuredClone({ cardId: A, items: [need(A), need(B)] })),
      },
    } as unknown as typeof studio.client;
    const view = mountPreview(client, A, PREVIEW_IDS, { surfaces: fakeSurfaces() });
    mounted.push(view.wrapper);
    useDraftStore().modelId = 'qwen-image-2.1';
    await until(() => {
      expect(
        view.wrapper.findAll('[data-testid="preview-history"] [data-testid="ref-circle"]'),
      ).toHaveLength(2);
      expect(button(view.wrapper, w().common.editArea).attributes('aria-disabled')).toBeUndefined();
    });
    return { ...view, frames, need };
  }

  /** The edit of the card finishes and takes the main: B is the main, A is a version. */
  async function editTakesMain(card: Awaited<ReturnType<typeof painting>>) {
    const { frames, need } = card;
    frames.set(A, { ...need(A), main: false });
    const taken = { ...need(B) };
    delete taken.main;
    frames.set(B, taken);
    await card.queryClient.invalidateQueries();
  }

  it('stays on its frame and keeps the strokes when an earlier edit of the same card finishes while the user paints', async () => {
    const card = await painting();
    await button(card.wrapper, 'Правити ділянку').trigger('click');
    paint(card);
    await editTakesMain(card);
    await flushPromises();
    expect(card.wrapper.emitted('open')).toBeUndefined();
    expect(
      card.wrapper.find('[data-testid="area-done"]').attributes('aria-disabled'),
    ).toBeUndefined();
  });

  it('follows the new main once the user has left the mode (the same card, no mode)', async () => {
    const card = await painting();
    await editTakesMain(card);
    await until(() => {
      expect(card.wrapper.emitted('open')?.at(-1)).toEqual([B]);
    });
  });
});

describe('Alt in the area mode', () => {
  const alt = (type: 'keydown' | 'keyup') =>
    new KeyboardEvent(type, {
      key: 'Alt',
      code: 'AltLeft',
      altKey: type === 'keydown',
      bubbles: true,
      cancelable: true,
    });

  it('turns the chosen tool the other way while it is held, keeps it for the stroke that began with it, and shuts the menu’s default', async () => {
    const opened = await openReady(true);
    const outside = alt('keydown');
    window.dispatchEvent(outside);
    expect(outside.defaultPrevented).toBe(false);
    window.dispatchEvent(alt('keyup'));

    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    const view = viewOf(opened).element;

    // Alt down: the brush erases, so nothing is painted — and the key's own default is shut
    const down = alt('keydown');
    window.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    await nextTick();
    firePointer(view, 'pointerdown', { x: 500, y: 300, alt: true });
    await nextTick();
    // Alt let go in the middle of the stroke: it is still the eraser's
    window.dispatchEvent(alt('keyup'));
    firePointer(view, 'pointermove', { x: 560, y: 340 });
    firePointer(view, 'pointerup', { x: 560, y: 340 });
    await nextTick();
    expect(done(opened).attributes('aria-disabled')).toBe('true');

    // Alt up: the brush paints again
    firePointer(view, 'pointerdown', { x: 500, y: 300 });
    firePointer(view, 'pointerup', { x: 500, y: 300 });
    await nextTick();
    expect(done(opened).attributes('aria-disabled')).toBeUndefined();
  });
});
