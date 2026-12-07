import { w } from '../../shared/i18n/index.ts';
import { inject, ref } from 'vue';

import { PROJECT_SCOPE, generationTarget } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { rememberMask } from '../../entities/frame/index.ts';

import type { Frame, FrameId, LayoutBox } from '@onart/contracts';
import type { MaskRef } from '../../entities/frame/index.ts';
import type { MaskKind } from '../../shared/ui/index.ts';
import type { AreaLayer } from './area-layer.ts';
import type { Ref } from 'vue';

/** What sending the painted area reads of the viewer. */
export interface AreaSendSource {
  /** The open frame's record. */
  frame: () => Frame | undefined;
  /** The mask layer. */
  layer: Ref<AreaLayer | null>;
  /** The painted area (none: null) and the boxes are confirmed: they go to the parameters panel with the frame. */
  handOff: (id: FrameId, mask: MaskRef | null, boxes: LayoutBox[]) => void;
  /** The boxes with words, as they stand now. */
  boxes: () => LayoutBox[];
}

/**
 * What the mask ref says of the kinds painted, from how many areas each holds as the studio will count them (`AREA_MIN`, so a faint smear is no
 * area): the detail and remove areas with their counts, and `editless` where no edit (fix) area is painted next to them.
 */
function kindsOf(
  areas: Readonly<Record<MaskKind, number>>,
): Pick<MaskRef, 'detail' | 'remove' | 'editless'> {
  return {
    ...(areas.detail === 0 ? {} : { detail: { areas: areas.detail } }),
    ...(areas.remove === 0 ? {} : { remove: { areas: areas.remove } }),
    ...(areas.edit === 0 && areas.remove + areas.detail > 0 ? { editless: true as const } : {}),
  };
}

/**
 * «Готово» of the area mode: the layer's mask is exported, uploaded as an asset of the project the edit will be made in (the session's, in
 * the anonymous session), remembered for the next visit and handed to the parameters panel with the frame and the boxes. `busy` is true while it goes;
 * a failure is a toast and the strokes stay. Nothing is sent while nothing is painted (`empty`) and no box has words; with only boxes, no mask is made.
 */
export function useAreaSend(source: AreaSendSource, empty: Readonly<Ref<boolean>>) {
  const { client } = useStudioApi();
  const scope = inject(PROJECT_SCOPE, null);
  const busy = ref(false);

  /** The project whose `.onart/refs` takes the mask: the one the edit will be generated in. */
  function projectOf(frame: Frame) {
    return (scope === null ? null : generationTarget(scope))?.projectId ?? frame.projectId;
  }

  /** The layer's mask as an uploaded asset, with the kinds painted in it. */
  async function uploadMask(frame: Frame): Promise<MaskRef> {
    const png = await source.layer.value?.png();
    if (png === undefined) {
      throw new Error('the mask could not be exported');
    }
    const areas = source.layer.value?.areas() ?? { remove: 0, edit: 1, detail: 0 };
    const file = new File([png], 'mask.png', { type: 'image/png' });
    const asset = await client.assets.upload({ projectId: projectOf(frame), file });
    rememberMask(asset.id, png);
    return { id: asset.id, width: frame.width, height: frame.height, ...kindsOf(areas) };
  }

  async function done(): Promise<void> {
    const frame = source.frame();
    const boxes = source.boxes();
    if (frame === undefined || busy.value || (empty.value && boxes.length === 0)) {
      return;
    }
    busy.value = true;
    try {
      source.handOff(frame.id, empty.value ? null : await uploadMask(frame), boxes);
    } catch (error) {
      console.error('The painted area was not sent', error);
      showToast({ text: w().common.areaNotSaved, failed: true });
    } finally {
      busy.value = false;
    }
  }

  return { busy, done };
}
