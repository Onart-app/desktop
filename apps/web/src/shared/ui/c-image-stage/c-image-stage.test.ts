import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { stubView } from '../../../testing/stub-view.ts';
import CImageStage from './index.vue';

import type { VueWrapper } from '@vue/test-utils';

const mountedStages: VueWrapper[] = [];

afterEach(() => {
  for (const wrapper of mountedStages.splice(0)) {
    wrapper.unmount();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A stage over a 1000 × 600 view with 40 / 24 px of room, showing a 2000 × 1000 picture unless told otherwise. */
async function open(props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
  const view = stubView();
  const wrapper = mount(CImageStage, {
    props: {
      itemKey: 'a',
      src: '/a/original',
      standIn: '/a/768',
      size: { width: 2000, height: 1000 },
      counter: '1 / 3',
      hasPrevious: false,
      hasNext: true,
      ...props,
    },
    slots,
    attachTo: document.body,
  });
  mountedStages.push(wrapper);
  await nextTick();
  return { wrapper, view };
}

const find = (wrapper: VueWrapper, id: string) => wrapper.find(`[data-testid="${id}"]`);
const scale = (wrapper: VueWrapper): number =>
  Number.parseFloat(
    (find(wrapper, 'preview-picture').element as HTMLElement).style.getPropertyValue('--zoom-s'),
  );

describe('c-image-stage', () => {
  it('shows the stand-in over the same box until the original has loaded and decoded', async () => {
    const { wrapper } = await open();
    expect(find(wrapper, 'preview-stand-in').attributes('src')).toBe('/a/768');
    expect(find(wrapper, 'preview-image').attributes('src')).toBe('/a/original');
    await find(wrapper, 'preview-image').trigger('load');
    await flushPromises();
    expect(find(wrapper, 'preview-stand-in').exists()).toBe(false);
  });

  it('holds the zoom at fit while the size is provisional and lets go when it is real', async () => {
    const { wrapper } = await open({ provisional: true, size: { width: 768, height: 384 } });
    const fit = scale(wrapper);
    const zoomIn = find(wrapper, 'preview-zoom-in');
    expect(zoomIn.attributes('disabled')).toBeDefined();
    expect(find(wrapper, 'preview-zoom-out').attributes('disabled')).toBeDefined();
    expect(wrapper.find('.c-segmented button:last-child').attributes('aria-disabled')).toBe('true');
    expect(find(wrapper, 'preview-level').exists()).toBe(false);
    wrapper.vm.command('in');
    await find(wrapper, 'preview-view').trigger('dblclick');
    await nextTick();
    expect(scale(wrapper)).toBe(fit);
    // the original tells its own size: the same aspect, so the fit is the same box on screen
    await wrapper.setProps({ provisional: false, size: { width: 2000, height: 1000 } });
    await nextTick();
    expect(scale(wrapper)).toBeCloseTo(0.46);
    expect(zoomIn.attributes('disabled')).toBeUndefined();
    wrapper.vm.command('in');
    await nextTick();
    expect(scale(wrapper)).toBeGreaterThan(0.46);
  });

  it('tells the drawn scale at fit and goes down to 100 % from the larger fit of a small frame', async () => {
    const { wrapper } = await open({ size: { width: 400, height: 200 } });
    const fit = scale(wrapper);
    expect(fit).toBeGreaterThan(1);
    expect(find(wrapper, 'preview-level').text().replace(/\D/g, '')).toBe(
      String(Math.round(fit * 100)),
    );
    wrapper.vm.command('actual');
    await nextTick();
    expect(scale(wrapper)).toBe(1);
    expect(find(wrapper, 'preview-level').exists()).toBe(false);
  });

  it('fits the next picture when the key changes', async () => {
    const { wrapper } = await open();
    wrapper.vm.command('actual');
    await nextTick();
    expect(scale(wrapper)).toBe(1);
    await wrapper.setProps({ itemKey: 'b', size: { width: 1000, height: 1000 } });
    await nextTick();
    // 600 − 2 · 24 px of room over 1000 px
    expect(scale(wrapper)).toBeCloseTo(0.552);
  });

  it('puts the border back where it stood when a double click zooms in «Шторка»', async () => {
    const { wrapper } = await open({
      against: { key: 'b', src: '/b/original', size: { width: 2000, height: 1000 } },
      mode: 'curtain',
      split: 0.5,
    });
    const view = find(wrapper, 'preview-view');
    const at = { clientX: 300, clientY: 300 };
    await view.trigger('click', { ...at, detail: 1 });
    await view.trigger('click', { ...at, detail: 2 });
    await view.trigger('dblclick', at);
    const splits = wrapper.emitted('split')?.map(([value]) => value);
    expect(splits?.[0]).not.toBe(0.5);
    expect(splits?.at(-1)).toBe(0.5);
  });

  it('puts the border back where it stood when a double tap zooms in «Шторка»', async () => {
    const { wrapper } = await open({
      against: { key: 'b', src: '/b/original', size: { width: 2000, height: 1000 } },
      mode: 'curtain',
      split: 0.5,
    });
    const view = find(wrapper, 'preview-view');
    const tap = { clientX: 300, clientY: 300, pointerId: 1, pointerType: 'touch' };
    await view.trigger('pointerdown', tap);
    await view.trigger('pointerup', tap);
    await view.trigger('click', { clientX: 300, clientY: 300, detail: 1 });
    await view.trigger('pointerdown', tap);
    await view.trigger('pointerup', tap);
    // the second tap's own click comes after the zoom and counts one: it must not put the border at the tap again
    await view.trigger('click', { clientX: 300, clientY: 300, detail: 1 });
    const splits = wrapper.emitted('split')?.map(([value]) => value);
    expect(splits?.[0]).not.toBe(0.5);
    expect(splits?.at(-1)).toBe(0.5);
  });

  it('leaves the border where it is on a double click that starts on the border', async () => {
    const { wrapper } = await open({
      against: { key: 'b', src: '/b/original', size: { width: 2000, height: 1000 } },
      mode: 'curtain',
      split: 0.5,
    });
    const view = find(wrapper, 'preview-view');
    await view.trigger('click', { clientX: 300, clientY: 300, detail: 1 });
    const moved = wrapper.emitted('split')?.length;
    // the border stops its own clicks: only the press and the `dblclick` reach the stage
    await find(wrapper, 'preview-border').trigger('pointerdown', { button: 2 });
    await view.trigger('dblclick', { clientX: 300, clientY: 300 });
    expect(wrapper.emitted('split')?.length).toBe(moved);
  });

  it('puts the border back on Esc or a right click during its drag, and a lost window ends the drag where it stands', async () => {
    const { wrapper } = await open({
      against: { key: 'b', src: '/b/original', size: { width: 2000, height: 1000 } },
      mode: 'curtain',
      split: 0.5,
    });
    const border = find(wrapper, 'preview-border').element;
    const pointer = (type: string, clientX: number): PointerEvent =>
      new PointerEvent(type, { clientX, clientY: 300, pointerId: 1, button: 0, buttons: 1 });
    const dragging = (): boolean => (wrapper.vm as unknown as { dragging: boolean }).dragging;
    const lastSplit = (): number | undefined => wrapper.emitted<[number]>('split')?.at(-1)?.[0];
    const ends = [
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' })),
      () => window.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true })),
    ];
    for (const end of ends) {
      border.dispatchEvent(pointer('pointerdown', 500));
      window.dispatchEvent(pointer('pointermove', 800));
      expect(dragging()).toBe(true);
      expect(lastSplit()).toBeGreaterThan(0.5);
      end();
      expect(dragging()).toBe(false);
      expect(lastSplit()).toBe(0.5);
    }
    border.dispatchEvent(pointer('pointerdown', 500));
    window.dispatchEvent(pointer('pointermove', 800));
    const dragged = lastSplit();
    window.dispatchEvent(new Event('blur'));
    expect(dragging()).toBe(false);
    expect(lastSplit()).toBe(dragged);
  });

  it('forwards a right click on the picture as `menu`', async () => {
    const { wrapper } = await open();
    await find(wrapper, 'preview-image').trigger('contextmenu');
    expect(wrapper.emitted('menu')).toHaveLength(1);
  });
});

describe('c-image-stage tool', () => {
  const press = (
    kind: string,
    init: { id?: number; button?: number; x?: number; y?: number } = {},
  ): PointerEvent =>
    new PointerEvent('pointerdown', {
      pointerId: init.id ?? 1,
      pointerType: kind,
      button: init.button ?? 0,
      buttons: 1,
      clientX: init.x ?? 400,
      clientY: init.y ?? 300,
      bubbles: true,
    });
  const phases = (wrapper: VueWrapper): string[] =>
    (wrapper.emitted<[string, PointerEvent]>('tool') ?? []).map(([phase]) => phase);
  const dragging = (wrapper: VueWrapper): boolean =>
    (wrapper.vm as unknown as { dragging: boolean }).dragging;

  it('hands the left button of a mouse and a first finger to the owner, and nothing else', async () => {
    const { wrapper } = await open({ tool: true });
    const view = find(wrapper, 'preview-view').element;
    view.dispatchEvent(press('mouse', { button: 1 }));
    view.dispatchEvent(press('mouse', { button: 2 }));
    expect(phases(wrapper)).toEqual([]);
    view.dispatchEvent(press('mouse'));
    expect(phases(wrapper)).toEqual(['down']);
    // the first finger is the tool's, a second one turns the press into a pinch and the owner drops its stroke
    view.dispatchEvent(press('touch', { id: 5 }));
    view.dispatchEvent(press('touch', { id: 6, x: 500 }));
    expect(phases(wrapper)).toEqual(['down', 'down', 'cancel']);
  });

  it('tells nothing while the tool is off, and a button of the stage is never a press of the tool', async () => {
    const { wrapper } = await open({ hasNext: true });
    find(wrapper, 'preview-view').element.dispatchEvent(press('mouse'));
    await wrapper.setProps({ tool: true });
    wrapper.find('button[aria-label="Наступний кадр"]').element.dispatchEvent(press('mouse'));
    expect(phases(wrapper)).toEqual([]);
  });

  it('follows a mouse in the air with `hover`, not a finger, and tells when it leaves', async () => {
    const { wrapper } = await open({ tool: true });
    const view = find(wrapper, 'preview-view').element;
    const move = (kind: string): PointerEvent =>
      new PointerEvent('pointermove', { pointerId: 1, pointerType: kind, bubbles: true });
    view.dispatchEvent(move('touch'));
    view.dispatchEvent(move('mouse'));
    view.dispatchEvent(new PointerEvent('pointerleave', { pointerId: 1, pointerType: 'mouse' }));
    expect(phases(wrapper)).toEqual(['hover', 'leave']);
  });

  it('sends no `hover` while a button is held', async () => {
    const { wrapper } = await open({ tool: true });
    const view = find(wrapper, 'preview-view').element;
    const move = (buttons: number): PointerEvent =>
      new PointerEvent('pointermove', {
        pointerId: 1,
        pointerType: 'mouse',
        buttons,
        bubbles: true,
      });
    view.dispatchEvent(move(1));
    view.dispatchEvent(move(4));
    expect(phases(wrapper)).toEqual([]);
    view.dispatchEvent(move(0));
    expect(phases(wrapper)).toEqual(['hover']);
  });

  it('pans a zoomed picture with the left button only without the tool; the middle button and Space always pan', async () => {
    const { wrapper } = await open();
    wrapper.vm.command('actual');
    await nextTick();
    const view = find(wrapper, 'preview-view').element;
    const drag = (event: PointerEvent): boolean => {
      view.dispatchEvent(event);
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId: event.pointerId,
          clientX: 500,
          clientY: 300,
          buttons: 1,
        }),
      );
      const moving = dragging(wrapper);
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: event.pointerId }));
      return moving;
    };
    expect(drag(press('mouse'))).toBe(true);
    await wrapper.setProps({ tool: true });
    expect(drag(press('mouse'))).toBe(false);
    expect(drag(press('mouse', { button: 1 }))).toBe(true);
    wrapper.vm.hold();
    expect(drag(press('mouse'))).toBe(true);
    wrapper.vm.release();
  });

  it('lets go of a held Space when the window loses focus or hides, since its keyup goes elsewhere', async () => {
    const { wrapper } = await open({ tool: true });
    wrapper.vm.hold();
    expect(wrapper.vm.armed).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(wrapper.vm.armed).toBe(false);
    wrapper.vm.hold();
    // a tab that is still visible keeps the hold
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wrapper.vm.armed).toBe(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wrapper.vm.armed).toBe(false);
  });

  it('keeps a double click from zooming while the tool is on', async () => {
    const dbl = { clientX: 400, clientY: 300 };
    const { wrapper } = await open({ tool: true });
    const fit = scale(wrapper);
    await find(wrapper, 'preview-view').trigger('dblclick', dbl);
    expect(scale(wrapper)).toBe(fit);
    // the same double click zooms a stage whose tool is off
    const plain = await open();
    await find(plain.wrapper, 'preview-view').trigger('dblclick', dbl);
    expect(scale(plain.wrapper)).toBeGreaterThan(fit);
  });

  it("reads a pointer as the frame pixel under it, and lays the overlay in the picture's box", async () => {
    const { wrapper } = await open({});
    const at = (clientX: number, clientY: number): { x: number; y: number } | undefined =>
      (
        wrapper.vm as unknown as {
          toImage: (e: MouseEvent) => { x: number; y: number } | undefined;
        }
      ).toImage(new MouseEvent('click', { clientX, clientY }));
    // fit: 0.46 of the 2000 × 1000 picture, centred in the 1000 × 600 view
    expect(at(40, 70)).toEqual({ x: 0, y: 0 });
    expect(at(500, 300)?.x).toBeCloseTo(1000);
    wrapper.vm.command('actual');
    await nextTick();
    expect(at(500, 300)).toEqual({ x: 1000, y: 500 });
    expect(at(0, 0)).toEqual({ x: 500, y: 200 });
  });
});
