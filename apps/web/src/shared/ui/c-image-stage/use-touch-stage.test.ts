import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

import { useTouchStage } from './use-touch-stage.ts';

import type { ZoomState } from './use-zoom.ts';

/** The part of a zoom state the touch handlers call, as spies. */
function fakeZoom() {
  const pinching = ref(false);
  const touch = { pinching, down: vi.fn(), move: vi.fn(), up: vi.fn() };
  const onPointerDown = vi.fn();
  const onDoubleClick = vi.fn();
  return {
    zoom: { touch, onPointerDown, onDoubleClick } as unknown as ZoomState,
    pinching,
    touch,
    onPointerDown,
    onDoubleClick,
  };
}

/** A pointer event at (`x`, `y`), `t` ms into the test: a finger unless it says `mouse`. */
const pointer = (
  x: number,
  y: number,
  t: number,
  who: { kind?: string; id?: number } = {},
): PointerEvent => {
  const event = new PointerEvent('pointerdown', {
    pointerId: who.id ?? 1,
    pointerType: who.kind ?? 'touch',
    clientX: x,
    clientY: y,
  });
  Object.defineProperty(event, 'timeStamp', { value: t });
  return event;
};

describe('useTouchStage', () => {
  it('hands a finger to the zoom and a mouse to its drag', () => {
    const { zoom, touch, onPointerDown } = fakeZoom();
    const stage = useTouchStage(zoom);
    const finger = pointer(10, 10, 0);
    stage.down(finger);
    expect(touch.down).toHaveBeenCalledWith(finger);
    expect(onPointerDown).not.toHaveBeenCalled();
    const mouse = pointer(10, 10, 0, { kind: 'mouse', id: 2 });
    stage.down(mouse);
    expect(onPointerDown).toHaveBeenCalledWith(mouse);
    stage.move(finger);
    expect(touch.move).toHaveBeenCalledWith(finger);
  });

  it('toggles the zoom at the second of two quick taps', () => {
    const { zoom, onDoubleClick, touch } = fakeZoom();
    const stage = useTouchStage(zoom);
    for (const t of [0, 150]) {
      stage.down(pointer(100, 100, t));
      stage.up(pointer(100, 100, t + 40));
    }
    expect(touch.up).toHaveBeenCalledTimes(2);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    // the third tap starts over
    stage.down(pointer(100, 100, 400));
    stage.up(pointer(100, 100, 440));
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });

  it('does not take slow, far or moved taps for a double tap', () => {
    const { zoom, onDoubleClick } = fakeZoom();
    const stage = useTouchStage(zoom);
    stage.down(pointer(100, 100, 0));
    stage.up(pointer(100, 100, 40));
    stage.down(pointer(100, 100, 500));
    stage.up(pointer(100, 100, 540));
    stage.down(pointer(300, 300, 700));
    stage.up(pointer(300, 300, 740));
    // a drag in between: the press is no tap
    stage.down(pointer(100, 100, 900));
    stage.move(pointer(160, 100, 920));
    stage.up(pointer(160, 100, 940));
    stage.down(pointer(160, 100, 1000));
    stage.up(pointer(160, 100, 1040));
    expect(onDoubleClick).not.toHaveBeenCalled();
  });

  it('takes no tap from a pinch', () => {
    const { zoom, pinching, onDoubleClick } = fakeZoom();
    const stage = useTouchStage(zoom);
    stage.down(pointer(100, 100, 0, { id: 1 }));
    pinching.value = true;
    stage.down(pointer(200, 100, 10, { id: 2 }));
    stage.up(pointer(100, 100, 50, { id: 1 }));
    stage.up(pointer(200, 100, 51, { id: 2 }));
    pinching.value = false;
    stage.down(pointer(100, 100, 100));
    stage.up(pointer(100, 100, 140));
    expect(onDoubleClick).not.toHaveBeenCalled();
  });

  it('lets the owner say what a tap is, after the zoom has let go of the finger', () => {
    const { zoom, onDoubleClick, touch } = fakeZoom();
    const stage = useTouchStage(zoom);
    const order: string[] = [];
    touch.up.mockImplementation(() => order.push('zoom'));
    const wasTap = vi.fn(() => {
      order.push('owner');
      return true;
    });
    stage.down(pointer(100, 100, 0));
    stage.move(pointer(160, 100, 10));
    stage.up(pointer(160, 100, 40), wasTap);
    stage.up(pointer(160, 100, 140), wasTap);
    expect(order).toEqual(['zoom', 'owner', 'zoom', 'owner']);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });

  it('forgets the last tap on a cancel', () => {
    const { zoom, onDoubleClick, touch } = fakeZoom();
    const stage = useTouchStage(zoom);
    stage.down(pointer(100, 100, 0));
    stage.up(pointer(100, 100, 40));
    stage.cancel(pointer(100, 100, 80));
    expect(touch.up).toHaveBeenCalledTimes(2);
    stage.down(pointer(100, 100, 120));
    stage.up(pointer(100, 100, 160));
    expect(onDoubleClick).not.toHaveBeenCalled();
  });

  it('toggles on a double click, unless the touch path just did', () => {
    const { zoom, onDoubleClick } = fakeZoom();
    const stage = useTouchStage(zoom);
    const click = new MouseEvent('dblclick');
    stage.dblclick(click);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    // the double tap's own dblclick follows within the quiet time
    stage.dblclick(click);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });
});
