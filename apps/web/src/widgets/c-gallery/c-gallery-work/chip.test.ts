import { describe, expect, it } from 'vitest';

import { workView } from './chip.ts';

describe('the working tile’s parts', () => {
  it('says «N / M» and the percent over a live picture of a request of several frames, and nothing in the middle', () => {
    expect(workView({ several: true, progress: 0.62, skip: false, picture: true })).toEqual({
      place: true,
      percent: 62,
      stateInChip: false,
      stateInMiddle: false,
      bar: false,
      skip: false,
      chip: true,
    });
  });

  it('says the percent alone for a request of one frame, rounded down', () => {
    const view = workView({ several: false, progress: 0.999, skip: false, picture: true });
    expect(view.place).toBe(false);
    expect(view.percent).toBe(99);
    expect(view.chip).toBe(true);
  });

  it('says a frame 41.7 % done as 41, the number the history circle and the queue head say', () => {
    expect(workView({ several: false, progress: 0.417, skip: false, picture: true }).percent).toBe(
      41,
    );
  });

  it('puts the state word in the chip when a picture comes with no count', () => {
    const view = workView({ several: false, progress: null, skip: false, picture: true });
    expect(view.stateInChip).toBe(true);
    expect(view.percent).toBeNull();
    expect(view.chip).toBe(true);
  });

  it('keeps the word in the middle and the bar above the chip while there is no picture', () => {
    const view = workView({ several: true, progress: 0.3, skip: false, picture: false });
    expect(view.stateInMiddle).toBe(true);
    expect(view.bar).toBe(true);
    expect(view.place).toBe(true);
  });

  it('has no chip for a request of one frame that waits, and «N / M» alone for one of several', () => {
    const alone = workView({ several: false, progress: null, skip: false, picture: false });
    expect(alone.chip).toBe(false);
    expect(alone.stateInMiddle).toBe(true);
    expect(alone.bar).toBe(false);

    const many = workView({ several: true, progress: null, skip: false, picture: false });
    expect(many.chip).toBe(true);
    expect(many.place).toBe(true);
    expect(many.percent).toBeNull();
  });

  it('puts the skip button in the chip of a request of one frame too', () => {
    const view = workView({ several: false, progress: 0.12, skip: true, picture: true });
    expect(view.skip).toBe(true);
    expect(view.chip).toBe(true);
    expect(view.place).toBe(false);
  });
});
