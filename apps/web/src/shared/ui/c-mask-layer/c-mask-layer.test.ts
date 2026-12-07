import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { fakeSurfaces } from './fake-surface.ts';
import CMaskLayer from './index.vue';

import type { VueWrapper } from '@vue/test-utils';
import type { ToolPhase } from '../c-image-stage/tool-route.ts';

const mounted: VueWrapper[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
});

interface Layer {
  pointer: (phase: ToolPhase, event: PointerEvent) => void;
  undo: () => void;
  redo: () => void;
  clear: () => void;
  png: () => Promise<Blob | undefined>;
  empty: boolean;
  canUndo: boolean;
  drawing: boolean;
  steps: number;
  seek: (count: number) => void;
  lastPoint: { x: number; y: number } | undefined;
}

/** A layer over a 400 × 300 frame on fakes; the pointer's client point is the frame's pixel. */
function open(props: Record<string, unknown> = {}) {
  const seam = fakeSurfaces();
  const wrapper = mount(CMaskLayer, {
    props: {
      size: { width: 400, height: 300 },
      tool: 'brush',
      brush: 16,
      toImage: (event: MouseEvent) => ({ x: event.clientX, y: event.clientY }),
      surfaces: seam,
      ...props,
    },
    attachTo: document.body,
  });
  mounted.push(wrapper);
  const layer = wrapper.vm as unknown as Layer;
  const screen = seam.made[0];
  if (screen === undefined) {
    throw new Error('the layer made no surface');
  }
  return { wrapper, layer, screen };
}

const pointer = (type: string, x: number, init: PointerEventInit = {}): PointerEvent =>
  new PointerEvent(type, {
    pointerId: 1,
    pointerType: 'mouse',
    clientX: x,
    clientY: 50,
    button: 0,
    buttons: 1,
    ...init,
  });

describe('c-mask-layer', () => {
  it('paints a stroke from a press to a release and keeps it as one step', async () => {
    const { layer, screen } = open();
    expect(layer.empty).toBe(true);
    layer.pointer('down', pointer('pointerdown', 100));
    window.dispatchEvent(pointer('pointermove', 140));
    window.dispatchEvent(pointer('pointermove', 180));
    expect(layer.drawing).toBe(true);
    window.dispatchEvent(pointer('pointerup', 180));
    await nextTick();
    expect(layer.drawing).toBe(false);
    expect(layer.empty).toBe(false);
    expect(layer.canUndo).toBe(true);
    // the stroke is drawn as it goes: the dot, then a segment per move
    expect(screen.calls).toEqual(['stroke:brush:16:1', 'stroke:brush:16:2', 'stroke:brush:16:2']);
  });

  it('calls the stroke off on Esc, on a pinch, and leaves no step', async () => {
    const { layer, screen } = open();
    layer.pointer('down', pointer('pointerdown', 100));
    window.dispatchEvent(pointer('pointermove', 140));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
    await nextTick();
    expect(layer.drawing).toBe(false);
    expect(layer.canUndo).toBe(false);
    expect(screen.painted).toEqual([]);
    layer.pointer('down', pointer('pointerdown', 100, { pointerType: 'touch' }));
    expect(layer.drawing).toBe(true);
    layer.pointer('cancel', pointer('pointerdown', 200, { pointerType: 'touch', pointerId: 2 }));
    await nextTick();
    expect(layer.drawing).toBe(false);
    expect(layer.canUndo).toBe(false);
  });

  it("keeps a finger's stroke alive through the long press's `contextmenu`, which a mouse's right click still ends", async () => {
    const { layer } = open();
    const menu = (): Event => new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    layer.pointer('down', pointer('pointerdown', 100, { pointerType: 'touch' }));
    window.dispatchEvent(pointer('pointermove', 140, { pointerType: 'touch' }));
    const eaten = menu();
    document.body.dispatchEvent(eaten);
    expect(eaten.defaultPrevented).toBe(true);
    expect(layer.drawing).toBe(true);
    window.dispatchEvent(pointer('pointerup', 140, { pointerType: 'touch' }));
    await nextTick();
    expect(layer.empty).toBe(false);
    // the stroke is over: the browser's menu event is nobody's any more
    const later = menu();
    document.body.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);

    layer.pointer('down', pointer('pointerdown', 100));
    window.dispatchEvent(pointer('pointermove', 140));
    document.body.dispatchEvent(menu());
    await nextTick();
    expect(layer.drawing).toBe(false);
  });

  it('draws with the tool and tip it is given at the press', () => {
    const { layer, wrapper, screen } = open({ tool: 'eraser', brush: 64 });
    layer.pointer('down', pointer('pointerdown', 100));
    window.dispatchEvent(pointer('pointerup', 100));
    expect(screen.calls[0]).toBe('stroke:eraser:64:1');
    expect(wrapper.props('brush')).toBe(64);
  });

  it('exports the mask and undoes and clears it', async () => {
    const { layer, screen } = open();
    layer.pointer('down', pointer('pointerdown', 100));
    window.dispatchEvent(pointer('pointerup', 100));
    const blob = await layer.png();
    expect(blob?.type).toBe('image/png');
    expect(screen.calls).toContain('png');
    layer.undo();
    expect(screen.painted).toEqual([]);
  });

  it('starts a new, empty mask when the frame changes size', async () => {
    const { wrapper, layer } = open();
    layer.pointer('down', pointer('pointerdown', 100));
    window.dispatchEvent(pointer('pointerup', 100));
    expect(layer.empty).toBe(false);
    await wrapper.setProps({ size: { width: 800, height: 600 } });
    expect(layer.empty).toBe(true);
    expect(layer.canUndo).toBe(false);
  });

  it('sets the tip with a Ctrl drag by its height over the zoom, clamped per move, painting nothing', async () => {
    const { wrapper, layer, screen } = open({ brush: 60, scale: 2 });
    layer.pointer('down', pointer('pointerdown', 100, { ctrlKey: true, clientY: 100 }));
    await nextTick();
    expect(layer.drawing).toBe(false);
    expect(wrapper.find('[data-testid="mask-size"]').text()).toBe('60 px');
    // 40 screen px down at zoom 2: 20 frame px
    window.dispatchEvent(pointer('pointermove', 100, { clientY: 140 }));
    await nextTick();
    expect(wrapper.emitted('update:brush')?.at(-1)).toEqual([80]);
    expect(wrapper.find('[data-testid="mask-size"]').text()).toBe('80 px');
    // far past the top end, then back: the travel past 200 is not banked
    window.dispatchEvent(pointer('pointermove', 100, { clientY: 1000 }));
    expect(wrapper.emitted('update:brush')?.at(-1)).toEqual([200]);
    window.dispatchEvent(pointer('pointermove', 100, { clientY: 990 }));
    expect(wrapper.emitted('update:brush')?.at(-1)).toEqual([195]);
    window.dispatchEvent(pointer('pointermove', 100, { clientY: -5000 }));
    expect(wrapper.emitted('update:brush')?.at(-1)).toEqual([20]);
    window.dispatchEvent(pointer('pointerup', 100, { clientY: -5000 }));
    await nextTick();
    expect(wrapper.find('[data-testid="mask-size"]').exists()).toBe(false);
    expect(wrapper.emitted('update:brush')?.at(-1)).toEqual([20]);
    expect(screen.calls).toEqual([]);
    expect(layer.canUndo).toBe(false);
  });

  it('puts the old tip back when a Ctrl drag is called off', async () => {
    const { wrapper, layer } = open({ brush: 60 });
    layer.pointer('down', pointer('pointerdown', 100, { ctrlKey: true, clientY: 100 }));
    window.dispatchEvent(pointer('pointermove', 100, { clientY: 130 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
    await nextTick();
    expect(wrapper.emitted('update:brush')?.at(-1)).toEqual([60]);
    expect(wrapper.find('[data-testid="mask-size"]').exists()).toBe(false);
  });

  it('paints a straight line from the last point with Shift, and a plain press when there is none', async () => {
    const { layer, screen } = open();
    // no stroke in force: a Shift press is a plain press
    layer.pointer('down', pointer('pointerdown', 50, { shiftKey: true }));
    window.dispatchEvent(pointer('pointerup', 50));
    expect(screen.calls).toEqual(['stroke:brush:16:1']);
    expect(layer.lastPoint).toEqual({ x: 50, y: 50 });
    layer.pointer('down', pointer('pointerdown', 300, { shiftKey: true }));
    window.dispatchEvent(pointer('pointermove', 340));
    window.dispatchEvent(pointer('pointerup', 340));
    await nextTick();
    expect(screen.calls.slice(1)).toEqual(['stroke:brush:16:2', 'stroke:brush:16:2']);
    expect(layer.steps).toBe(2);
    // the next Shift press goes on from the end of the line
    expect(layer.lastPoint).toEqual({ x: 340, y: 50 });
    layer.undo();
    expect(layer.lastPoint).toEqual({ x: 50, y: 50 });
  });

  it('goes to a count of steps with `seek`, adding none', () => {
    const { layer } = open();
    [100, 200].forEach((x) => {
      layer.pointer('down', pointer('pointerdown', x));
      window.dispatchEvent(pointer('pointerup', x));
    });
    layer.seek(1);
    expect(layer.steps).toBe(1);
    expect(layer.canUndo).toBe(true);
    layer.seek(2);
    expect(layer.steps).toBe(2);
  });

  it('traces the outline once, when idle after a committed step: not in a drag, once for a run of undos', async () => {
    vi.useFakeTimers();
    const { wrapper, layer, screen } = open();
    const traces = (): number => screen.calls.filter((call) => call.startsWith('trace:')).length;
    const outline = (): string | undefined =>
      wrapper.find('[data-testid="mask-ants-edit"]').attributes('d');
    layer.pointer('down', pointer('pointerdown', 100));
    window.dispatchEvent(pointer('pointermove', 140));
    // the ants hide while a stroke is drawn, and nothing is traced
    await vi.advanceTimersByTimeAsync(500);
    expect(traces()).toBe(0);
    window.dispatchEvent(pointer('pointerup', 140));
    await vi.advanceTimersByTimeAsync(0);
    // after the release nothing is traced until the new trace lands
    expect(traces()).toBe(0);
    await vi.advanceTimersByTimeAsync(150);
    expect(traces()).toBe(1);
    expect(outline()).toMatch(/^M/);
    layer.pointer('down', pointer('pointerdown', 200));
    window.dispatchEvent(pointer('pointerup', 200));
    await vi.advanceTimersByTimeAsync(150);
    expect(traces()).toBe(2);
    layer.undo();
    layer.redo();
    layer.undo();
    await vi.advanceTimersByTimeAsync(150);
    expect(traces()).toBe(3);
    layer.seek(0);
    await vi.advanceTimersByTimeAsync(150);
    expect(outline()).toBe('');
  });
});
