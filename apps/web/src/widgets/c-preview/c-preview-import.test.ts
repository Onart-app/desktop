import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { button, mounted, press, toastTexts } from './test-dom.ts';
import { useDraftStore } from '../../features/compose/index.ts';
import { mountPreview } from './test-harness.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

type StudioOptions = Parameters<typeof fakePreviewStudio>[0];

/** Mounts the preview on `frameId` over a fake studio and waits until the frame's info is drawn. */
const open = async (frameId: FrameId, options?: StudioOptions) => {
  const studio = fakePreviewStudio(options);
  const view = mountPreview(studio.client, frameId, PREVIEW_IDS);
  mounted.push(view.wrapper);
  await until(() => {
    expect(view.wrapper.find('.c-preview-info').exists()).toBe(true);
  });
  return { ...studio, ...view };
};

/** A page that can copy a picture; records what `clipboard.write` got and which URLs were fetched. */
function stubClipboard() {
  const written: { data: Record<string, Promise<Blob>> }[][] = [];
  const writeText = vi.fn(() => Promise.resolve());
  const urls: string[] = [];
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal(
    'ClipboardItem',
    class {
      readonly data: Record<string, Promise<Blob>>;
      constructor(data: Record<string, Promise<Blob>>) {
        this.data = data;
      }
    },
  );
  vi.stubGlobal('navigator', {
    clipboard: {
      write: (items: { data: Record<string, Promise<Blob>> }[]) => {
        written.push(items);
        return Promise.resolve();
      },
      writeText,
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      urls.push(url);
      return Promise.resolve(new Response(new Blob(['png'], { type: 'image/png' })));
    }),
  );
  return { written, writeText, urls };
}

let toastHost: ReturnType<typeof mount<typeof CToastHost>>;
beforeEach(() => {
  toastHost = mount(CToastHost, { attachTo: document.body });
});
afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  toastHost.unmount();
  clearToasts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Ctrl+C and Ctrl+Shift+C in the preview', () => {
  it('Ctrl+C puts the open frame’s PNG on the clipboard from the key itself, and says so', async () => {
    const clipboard = stubClipboard();
    await open(B);
    const event = press('KeyC', { ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    // called in the key's own task, with the picture still a promise
    expect(clipboard.written).toHaveLength(1);
    expect(clipboard.urls).toEqual([`/files/${B}?format=png`]);
    const blob = await clipboard.written[0]?.[0]?.data['image/png'];
    expect(blob?.type).toBe('image/png');
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.frameActions.imageCopied);
    });
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('leaves Ctrl+C to the browser while text is selected', async () => {
    const clipboard = stubClipboard();
    await open(B);
    vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'a fox' } as Selection);
    const event = press('KeyC', { ctrlKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(clipboard.written).toEqual([]);
  });

  it('Ctrl+Shift+C copies the prompt, even with text selected', async () => {
    const clipboard = stubClipboard();
    await open(A);
    vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'a fox' } as Selection);
    press('KeyC', { ctrlKey: true, shiftKey: true });
    await until(() => {
      expect(clipboard.writeText).toHaveBeenCalledWith('a fox in snow');
    });
    await until(() => {
      expect(toastTexts()).toContain(
        w().web.widgets.cPreview.copy.done(w().web.widgets.cPreview.block.promptCopy),
      );
    });
    expect(clipboard.written).toEqual([]);
  });
});

describe('the preview of an uploaded picture', () => {
  const uploaded = { imported: true } satisfies StudioOptions;

  it('offers no «Деталізувати», even where the panel has a model and a prompt that could refine: the button is refused and D does nothing', async () => {
    const { wrapper, intents, calls } = await open(A, uploaded);
    useDraftStore().modelId = 'qwen-image-2.1';
    useDraftStore().prompt = 'a cat';
    await wrapper.vm.$nextTick();
    const detail = button(wrapper, w().web.features.frameActions.rows.detail);
    expect(detail.attributes('aria-disabled')).toBe('true');
    await detail.trigger('click');
    press('KeyD');
    expect(intents).toEqual([]);
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(calls.submit).not.toHaveBeenCalled();
  });

  it('refuses «Збільшити до 2048» on a picture of 2048 or more', async () => {
    const { wrapper } = await open(A, { imported: true, over: { width: 3000, height: 2000 } });
    expect(
      button(wrapper, w().web.features.frameActions.rows.upscale).attributes('aria-disabled'),
    ).toBe('true');
    expect(
      wrapper.find(`button[aria-label="${w().web.features.frameActions.rows.cutout}"]`).exists(),
    ).toBe(true);
  });

  it('takes the keys of what it has no data for and does nothing', async () => {
    const clipboard = stubClipboard();
    const { intents, calls } = await open(A, uploaded);
    for (const init of [{ code: 'KeyT' }, { code: 'KeyC', ctrlKey: true, shiftKey: true }]) {
      const event = press(init.code, init);
      expect(event.defaultPrevented, init.code).toBe(true);
    }
    expect(intents).toEqual([]);
    expect(calls.submit).not.toHaveBeenCalled();
    expect(clipboard.writeText).not.toHaveBeenCalled();
    expect(clipboard.written).toEqual([]);
  });

  it('copies its picture on Ctrl+C as a PNG, whatever it is stored as', async () => {
    const clipboard = stubClipboard();
    await open(A, uploaded);
    press('KeyC', { ctrlKey: true });
    expect(clipboard.urls).toEqual([`/files/${A}?format=png`]);
  });
});
