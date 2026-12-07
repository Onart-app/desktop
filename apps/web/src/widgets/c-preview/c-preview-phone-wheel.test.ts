import { describe, expect, it, vi } from 'vitest';

import { stubView } from '../../testing/stub-view.ts';
import { B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { openPhone, setupPhone } from './phone-dom.ts';
import { press } from './test-dom.ts';
import { wheel } from './zoom-dom.ts';

setupPhone(stubView);

/** Mounts the preview on the second frame over a fake studio at phone width. */
const open = () => openPhone(fakePreviewStudio(), B, PREVIEW_IDS);

describe('the phone preview and the desktop zoom', () => {
  it('lets no wheel through to the gallery behind, except the info sheet its own scroll', async () => {
    const { wrapper } = await open();
    for (const selector of [
      '[data-testid="preview-stage"]',
      '[data-testid="preview-strip"]',
      '[data-testid="preview-bar"]',
    ]) {
      expect(wheel(wrapper.find(selector).element).defaultPrevented, selector).toBe(true);
    }
    const body = wrapper.find('[data-testid="preview-sheet-body"]').element;
    expect(wheel(body).defaultPrevented).toBe(false);
    expect(wheel(body, { ctrlKey: true }).defaultPrevented).toBe(true);
    const behind = document.createElement('div');
    document.body.append(behind);
    expect(wheel(behind).defaultPrevented).toBe(true);
    behind.remove();
  });

  it('pans the zoomed view with the wheel and zooms it with Ctrl+wheel, as the desktop stage does', async () => {
    const { wrapper } = await open();
    const stage = wrapper.find('[data-testid="preview-stage"]').element;
    const picture = wrapper.find('[data-testid="preview-picture"]').element as HTMLElement;
    const at = (name: string): number => Number.parseFloat(picture.style.getPropertyValue(name));
    stage.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 400 }));
    await wrapper.vm.$nextTick();
    const [y, scale] = [at('--zoom-y'), at('--zoom-s')];
    expect(wheel(stage, { deltaY: 100 }).defaultPrevented).toBe(true);
    await wrapper.vm.$nextTick();
    expect(at('--zoom-y')).toBeCloseTo(y - 100, 6);
    expect(wheel(stage, { deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true);
    await wrapper.vm.$nextTick();
    expect(at('--zoom-s')).toBeGreaterThan(scale);
  });

  it('keeps the slides at ?w=1600 and fetches only those 1600 px previews of the neighbours', async () => {
    const loaded: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(url: string) {
          loaded.push(url);
        }
      },
    );
    const { wrapper } = await open();
    expect(loaded.sort()).toEqual(['/files/frm_000000000a?w=1600', '/files/frm_000000000c?w=1600']);
    const sources = wrapper
      .findAll('[data-testid="preview-track"] img')
      .map((item) => item.attributes('src'));
    expect(sources.every((src) => src?.endsWith('?w=1600') === true)).toBe(true);
  });

  it('takes the zoom keys and does nothing with them; Space is a plain close', async () => {
    const { wrapper } = await open();
    for (const [code, init] of [
      ['Equal', {}],
      ['Minus', {}],
      ['Digit0', { shiftKey: true }],
      ['Digit1', { shiftKey: true }],
    ] as const) {
      expect(press(code, init).defaultPrevented, code).toBe(true);
    }
    expect(localStorage.getItem('onart.preview')).toBeNull();
    expect(wrapper.emitted('close')).toBeUndefined();
    press('Space');
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
});
