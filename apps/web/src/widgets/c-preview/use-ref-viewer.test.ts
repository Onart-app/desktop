import { describe, expect, it } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

import { useRefViewer } from './use-ref-viewer.ts';

import type { FrameId } from '@onart/contracts';

const id = (name: string): FrameId => name as FrameId;

/** A viewer whose frame follows what it is asked to open, as the route does. */
function setup(start: string) {
  const shown = ref<FrameId | null>(id(start));
  const closed: string[] = [];
  const scope = effectScope();
  const viewer = scope.run(() =>
    useRefViewer({
      frameId: () => shown.value,
      open: (target) => {
        shown.value = target;
      },
      close: () => {
        closed.push('close');
      },
    }),
  );
  if (viewer === undefined) {
    throw new Error('no viewer');
  }
  return { shown, closed, viewer, scope };
}

describe('useRefViewer', () => {
  it('opens a reference as a frame and returns to the frame it was picked on, one step per «Назад»', async () => {
    const { shown, closed, viewer, scope } = setup('a');
    viewer.showRefs([id('b'), id('c')], 1);
    await nextTick();
    expect(shown.value).toBe('c');
    viewer.showRefs([id('d')], 0);
    await nextTick();
    expect(shown.value).toBe('d');

    expect(viewer.returns.value).toBe(true);
    viewer.leave();
    await nextTick();
    expect(shown.value).toBe('c');
    viewer.leave();
    await nextTick();
    expect(shown.value).toBe('a');
    expect(closed).toEqual([]);
    // the trail is spent: the leave control closes now
    expect(viewer.returns.value).toBe(false);
    viewer.leave();
    expect(closed).toEqual(['close']);
    scope.stop();
  });

  it('forgets the way back when the frame changes by any other road', async () => {
    const { shown, closed, viewer, scope } = setup('a');
    viewer.showRefs([id('b')], 0);
    await nextTick();
    // a neighbour, not the trail, shows the next frame
    shown.value = id('z');
    await nextTick();
    expect(viewer.returns.value).toBe(false);
    viewer.leave();
    expect(shown.value).toBe('z');
    expect(closed).toEqual(['close']);
    scope.stop();
  });
});
