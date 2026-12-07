import { effectScope } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';

import { readFrameDrag, useDragCount, useDragKind } from './frame-drag.ts';
import { forgetHanded, startCarry } from './pointer-drag.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

const A = 'frm_0000000001' as FrameId;
const B = 'frm_0000000002' as FrameId;

/** A cancelable drag event of `type` carrying `types`. */
const dragEvent = (type: string, types: string[] = []): DragEvent => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types, dropEffect: 'move' } });
  return event as DragEvent;
};

const pointer = (type: string, x: number, y: number): PointerEvent =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    clientX: x,
    clientY: y,
  });

/** The shell takes over a carry of `ids` at the window's edge (a fake bridge, the pointer leaves the window). */
const handOver = (ids: FrameId[]): void => {
  Reflect.set(window, 'onartShell', {
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: () => Promise.resolve(null),
  });
  startCarry(pointer('pointerdown', 100, 100), ids, {
    onFail: () => undefined,
    hitTest: () => null,
  });
  window.dispatchEvent(pointer('pointermove', 150, 100));
  window.dispatchEvent(pointer('pointermove', -10, 100));
};

afterEach(() => {
  window.dispatchEvent(dragEvent('dragend'));
  forgetHanded();
  Reflect.deleteProperty(window, 'onartShell');
});

describe('the drag kind over the window', () => {
  it('follows a file drag, even with nested enters, and ends on drop', () => {
    const scope = effectScope();
    const kind = scope.run(() => useDragKind());
    expect(kind?.value).toBeNull();

    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    expect(kind?.value).toBe('file');
    window.dispatchEvent(dragEvent('dragleave'));
    expect(kind?.value).toBe('file');
    window.dispatchEvent(dragEvent('dragleave'));
    expect(kind?.value).toBeNull();

    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    window.dispatchEvent(dragEvent('drop'));
    expect(kind?.value).toBeNull();
    scope.stop();
  });

  it('is «frame» while the pointer carries frames, and back to nothing when the carry ends', () => {
    const scope = effectScope();
    const kind = scope.run(() => useDragKind());
    startCarry(pointer('pointerdown', 100, 100), [A], {
      onFail: () => undefined,
      hitTest: () => null,
    });
    expect(kind?.value).toBeNull();
    window.dispatchEvent(pointer('pointermove', 120, 100));
    expect(kind?.value).toBe('frame');
    window.dispatchEvent(pointer('pointercancel', 120, 100));
    expect(kind?.value).toBeNull();
    scope.stop();
  });

  it('stops listening with the last scope', () => {
    const first = effectScope();
    const second = effectScope();
    const kind = first.run(() => useDragKind());
    second.run(() => useDragKind());
    first.stop();
    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    expect(kind?.value).toBe('file');
    second.stop();
    expect(kind?.value).toBeNull();
    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    expect(kind?.value).toBeNull();
  });
});

describe('files from Explorer over the window', () => {
  it('are cancelled with the drop effect «none» where no zone took them, so the browser never opens them', () => {
    const scope = effectScope();
    scope.run(() => useDragKind());
    const over = dragEvent('dragover', ['Files']);
    window.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(over.dataTransfer?.dropEffect).toBe('none');

    const text = dragEvent('dragover', ['text/plain']);
    window.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
    scope.stop();
  });

  it('a window drop of a file is prevented too', () => {
    const scope = effectScope();
    scope.run(() => useDragKind());
    const drop = dragEvent('drop', ['Files']);
    window.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);

    const text = dragEvent('drop', ['text/plain']);
    window.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
    scope.stop();
  });
});

describe('a drag the shell took over, coming back into the window', () => {
  it('counts as frames and reads their ids until the drop', () => {
    handOver([A, B]);
    const scope = effectScope();
    const kind = scope.run(() => useDragKind());
    expect(readFrameDrag()).toEqual([A, B]);

    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    expect(kind?.value).toBe('frame');

    window.dispatchEvent(dragEvent('drop', ['Files']));
    expect(readFrameDrag()).toEqual([]);
    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    expect(kind?.value).toBe('file');
    scope.stop();
  });

  it('answers «copy» over the window, so no red sign shows', () => {
    handOver([A]);
    const scope = effectScope();
    scope.run(() => useDragKind());
    const over = dragEvent('dragover', ['Files']);
    window.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(over.dataTransfer?.dropEffect).toBe('copy');
    scope.stop();
  });

  it('a release over empty space is prevented, so the browser never opens the file', () => {
    handOver([A]);
    const scope = effectScope();
    scope.run(() => useDragKind());
    const drop = dragEvent('drop', ['Files']);
    window.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    scope.stop();
  });

  it('is forgotten once startDrag settles: a later Explorer «Files» drag reads as a file', async () => {
    handOver([A]);
    const scope = effectScope();
    const kind = scope.run(() => useDragKind());
    await until(() => {
      expect(readFrameDrag()).toEqual([]);
    });
    const over = dragEvent('dragover', ['Files']);
    window.dispatchEvent(over);
    expect(over.dataTransfer?.dropEffect).toBe('none');
    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    expect(kind?.value).toBe('file');
    scope.stop();
  });

  it('is forgotten at the next press', () => {
    handOver([A]);
    expect(readFrameDrag()).toEqual([A]);
    window.dispatchEvent(pointer('pointerdown', 5, 5));
    expect(readFrameDrag()).toEqual([]);
  });

  it('reads nothing when no drag is out', () => {
    expect(readFrameDrag()).toEqual([]);
  });
});

describe('how many pictures the drag carries', () => {
  /** A drag event whose `items` list `kinds`, as the browser lists the carried files before the drop. */
  const filesDrag = (type: string, kinds: string[]): DragEvent => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', {
      value: { types: ['Files'], items: kinds.map((kind) => ({ kind })), dropEffect: 'move' },
    });
    return event as DragEvent;
  };

  it('counts the files of an Explorer drag from its items, and is 0 once it ends or cannot tell', () => {
    const scope = effectScope();
    const count = scope.run(() => useDragCount());
    expect(count?.value).toBe(0);
    window.dispatchEvent(filesDrag('dragenter', ['file', 'file']));
    expect(count?.value).toBe(2);
    window.dispatchEvent(dragEvent('dragend'));
    expect(count?.value).toBe(0);
    // a drag that lists no items: nothing is told
    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    expect(count?.value).toBe(0);
    scope.stop();
  });

  it('counts the frames of a pointer carry and of the shell’s drag coming back', () => {
    const scope = effectScope();
    const count = scope.run(() => useDragCount());
    startCarry(pointer('pointerdown', 100, 100), [A, B], {
      onFail: () => undefined,
      hitTest: () => null,
    });
    window.dispatchEvent(pointer('pointermove', 150, 100));
    expect(count?.value).toBe(2);
    window.dispatchEvent(pointer('pointerup', 150, 100));
    expect(count?.value).toBe(0);

    handOver([A]);
    window.dispatchEvent(dragEvent('dragenter', ['Files']));
    expect(count?.value).toBe(1);
    scope.stop();
  });
});
