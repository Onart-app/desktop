import { expect } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { fakeSurfaces } from '../../shared/ui/index.ts';
import { until } from '../../testing/until.ts';
import { openZoom } from './zoom-dom.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountOptions } from './test-harness.ts';
import type { ZoomOpened } from './zoom-dom.ts';
import type { FrameId } from '@onart/contracts';

/** What an area test opens the viewer over: the fake studio, the frame shown and the order the viewer walks. */
export interface AreaSetting<S extends { client: StudioClient }> {
  studio: S;
  frameId: FrameId;
  order: readonly FrameId[];
}

/**
 * The viewer over `setting` with the mask layer on fakes and the panel's model set; resolves when the edit button stands. With `ready`
 * (the studio's model has the mode) it waits until the model list has told the button can work.
 */
export async function openArea<S extends { client: StudioClient }>(
  setting: AreaSetting<S>,
  ready: boolean,
  options: MountOptions = {},
) {
  const surfaces = fakeSurfaces();
  const { studio } = setting;
  const opened = await openZoom(studio, setting.frameId, setting.order, { surfaces, ...options });
  useDraftStore().modelId = 'qwen-image-2.1';
  const edit = () => opened.wrapper.find('[data-testid="preview-edit-area"]');
  await until(() => {
    expect(edit().exists()).toBe(true);
  });
  if (ready) {
    await until(() => {
      expect(edit().attributes('aria-disabled')).toBeUndefined();
    });
  }
  return { ...opened, surfaces, studio };
}

/** «Готово» in the area mode's tools. */
export const areaDone = (opened: Pick<ZoomOpened, 'wrapper'>) =>
  opened.wrapper.find('[data-testid="area-done"]');
/** The mask layer over the picture. */
export const areaLayer = (opened: ZoomOpened) => opened.wrapper.find('[data-testid="mask"]');
