import { w } from '../../shared/i18n/index.ts';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineComponent, nextTick, ref } from 'vue';

import { DEAD_REASONS, useActStore } from '../../shared/lib/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { until } from '../../testing/until.ts';
import { useAreaActs } from './use-area-acts.ts';

import type { MaskStep } from '../../shared/ui/index.ts';
import type { AreaLayer } from './area-layer.ts';
import type { FrameId } from '@onart/contracts';

const FRAME = 'frm_0000000001' as FrameId;

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  clearToasts();
});

/** A layer that counts steps as the mask layer does: a stroke adds one, `seek` moves within what it holds. */
function fakeLayer() {
  const state = { steps: 0, held: 0 };
  const layer = ref<AreaLayer | null>(null);
  layer.value = {
    get steps() {
      return state.steps;
    },
    get empty() {
      return state.steps === 0;
    },
    drawing: false,
    seek: (count: number) => {
      state.steps = count;
    },
    pointer: () => undefined,
    clear: () => undefined,
    cancel: () => undefined,
    png: () => Promise.resolve(undefined),
    retag: () => false,
    areas: () => ({ remove: 0, edit: 0, detail: 0 }),
    painted: { remove: false, edit: false, detail: false },
  };
  return { layer, state };
}

/** The wiring inside a component (it ends its rows with the component). */
function wired(open: FrameId | null = FRAME) {
  const { layer, state } = fakeLayer();
  const frame = { id: open };
  let acts!: ReturnType<typeof useAreaActs>;
  const wrapper = mount(
    defineComponent({
      setup() {
        acts = useAreaActs({ layer, frameId: () => frame.id, name: () => 'Frame 1' });
        return () => null;
      },
    }),
  );
  /** A committed step: the layer holds one step more, the wiring is told. */
  const stroke = (kind: MaskStep['kind'] = 'stroke', folded = false): void => {
    state.steps = folded ? state.steps : state.steps + 1;
    acts.onStep({ kind, steps: state.steps, folded });
  };
  return { acts, wrapper, layer, state, stroke, frame };
}

const rows = () => useActStore().rows;

describe('the area mode in the action history', () => {
  it('records a quiet row per step in the visit group, with the frame and its name', () => {
    const { acts, stroke } = wired();
    acts.begin(true);
    stroke('stroke');
    stroke('erase');
    expect(rows().map((row) => [row.label, row.group, row.quiet])).toEqual([
      [w().common.areaActWords.stroke, 'area-1', true],
      [w().common.areaActWords.erase, 'area-1', true],
    ]);
    expect(rows()[0]?.frames).toEqual([FRAME]);
    expect(rows()[0]?.detail).toBe('Frame 1');
  });

  it('seeks the layer with the rows: undo takes a step off, redo puts it back', async () => {
    const { acts, stroke, state } = wired();
    acts.begin(true);
    stroke();
    stroke();
    acts.undo();
    await until(() => {
      expect(state.steps).toBe(1);
    });
    acts.redo();
    await until(() => {
      expect(state.steps).toBe(2);
    });
  });

  it('fences ↶ at the visit: a row of another act is not reached, and ↷ follows the group', async () => {
    const act = useActStore();
    act.record({
      mark: 'setting',
      label: 'Перейменовано',
      undo: () => undefined,
      redo: () => undefined,
    });
    const { acts, stroke } = wired();
    acts.begin(true);
    expect(acts.canUndo.value).toBe(false);
    stroke();
    expect(acts.canUndo.value).toBe(true);
    acts.undo();
    await until(() => {
      expect(acts.canUndo.value).toBe(false);
    });
    expect(acts.canRedo.value).toBe(true);
    // the foreign row stays in force: the fence stopped there
    expect(act.rows[0]?.state).toBe('done');
    acts.undo();
    await until(() => {
      expect(toasts.map((toast) => toast.text)).toContain(w().web.shared.ui.toast.nothingToUndo);
    });
    expect(act.rows[0]?.state).toBe('done');
  });

  it('counts steps with the layer’s folds: a step the bound folded shifts nothing', async () => {
    const { acts, stroke, state } = wired();
    acts.begin(true);
    stroke();
    stroke();
    // the layer's bound folds its oldest step into the base: it holds the same count, the wiring one fold more
    state.steps = 2;
    stroke('stroke', true);
    // three steps in all, the layer holds two
    acts.undo();
    await until(() => {
      expect(state.steps).toBe(1);
    });
  });

  it('«Готово» folds the visit: its rows go and the fence lifts', () => {
    const { acts, stroke } = wired();
    acts.begin(true);
    stroke();
    stroke();
    acts.fold();
    expect(rows()).toEqual([]);
    expect(acts.canUndo.value).toBe(false);
  });

  it('a cancel that keeps the strokes leaves one row «Ділянку намальовано» that takes them off and puts them back', async () => {
    const { acts, stroke, state } = wired();
    acts.begin(true);
    stroke();
    stroke();
    acts.end();
    expect(rows().map((row) => row.label)).toEqual([w().common.areaActWords.painted]);
    acts.undo();
    await nextTick();
    await until(() => {
      expect(state.steps).toBe(0);
    });
    acts.redo();
    await until(() => {
      expect(state.steps).toBe(2);
    });
  });

  it('a cancel with nothing in force leaves no row', async () => {
    const { acts, stroke, state } = wired();
    acts.begin(true);
    stroke();
    acts.undo();
    await until(() => {
      expect(state.steps).toBe(0);
    });
    acts.end();
    expect(rows().filter((row) => row.state !== 'dead')).toEqual([]);
  });

  it('the kept row dies when the layer is dropped', () => {
    const { acts, stroke } = wired();
    acts.begin(true);
    stroke();
    acts.end();
    acts.drop();
    expect(rows()[0]?.state).toBe('dead');
    expect(rows()[0]?.reason).toBe(DEAD_REASONS.gone);
  });

  it('records nothing when no frame is open', () => {
    const { acts, stroke } = wired(null);
    acts.begin(true);
    stroke();
    expect(rows()).toEqual([]);
  });
});
