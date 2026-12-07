import { UPSCALE_MAX_SIDE } from '@onart/contracts';

import {
  UPSCALE_SCALES,
  upscaleBlock,
  upscaleLongSide,
  upscaleWord,
} from '../../entities/frame/index.ts';

import { w } from '../../shared/i18n/index.ts';

import type { UpscaleSize } from '@onart/contracts';
import type { MenuEntry } from '../../shared/ui/index.ts';

/** A frame's pixel size. */
export interface FrameSize {
  width: number;
  height: number;
}

/** The value of the typed row, which never picks a size by itself (its field does). */
const LONG_SIDE_ROW = 'long-side';

/** The prefix of a factor row's value: `scale:2`. */
const SCALE_PREFIX = 'scale:';

/** The words of the typed long side's field. */
export const longSideWords = () => w().web.features.frameActions.longSide;

/** Whether some frame can take `size` (`upscaleBlock` null); a size no frame is known for may be taken, the studio decides. */
function someTakes(size: UpscaleSize, frames: readonly (FrameSize | undefined)[]): boolean {
  return (
    frames.length === 0 ||
    frames.some((frame) => frame === undefined || upscaleBlock(size, frame) === null)
  );
}

/** The factor of a row's value (`scale:2` → 2), or null when the value is not a factor row's. */
export function scaleOfRow(value: string): UpscaleSize | null {
  const scale = Number(value.slice(SCALE_PREFIX.length));
  return value.startsWith(SCALE_PREFIX) && UPSCALE_SCALES.some((one) => one === scale)
    ? { scale }
    : null;
}

/**
 * What a typed long side stands for over `frames` (the sizes of the frames asked, undefined where one is not known): the size to run,
 * or the words of why it cannot. A whole number of pixels, within what the resize takes, above the long side of at least one frame.
 */
export function readLongSide(
  text: string,
  frames: readonly (FrameSize | undefined)[],
): { size: UpscaleSize } | { refusal: string } {
  const typed = text.trim();
  if (!/^\d+$/.test(typed)) {
    return { refusal: longSideWords().notNumber };
  }
  const longSide = Number(typed);
  if (longSide > UPSCALE_MAX_SIDE) {
    return { refusal: longSideWords().tooBig(UPSCALE_MAX_SIDE) };
  }
  const size = { longSide };
  if (someTakes(size, frames)) {
    return { size };
  }
  const [only, ...rest] = frames;
  return {
    refusal:
      rest.length === 0 && only !== undefined
        ? longSideWords().notAbove(Math.max(only.width, only.height))
        : longSideWords().notAboveAny,
  };
}

/**
 * The rows of the second menu: «×2» and «×4» (where some frame can take them; over one known frame the row says the long side it makes),
 * a divider and the field that types a long side (`save` takes the typed text and says whether it ran).
 */
export function upscaleMenuEntries(
  frames: readonly (FrameSize | undefined)[],
  save: (text: string) => Promise<boolean>,
): MenuEntry[] {
  const [only] = frames;
  const scales = UPSCALE_SCALES.map((scale) => ({ scale })).filter((size) =>
    someTakes(size, frames),
  );
  return [
    ...scales.map((size): MenuEntry => ({
      value: `${SCALE_PREFIX}${String(size.scale)}`,
      label: upscaleWord(size),
      ...(frames.length === 1 && only !== undefined
        ? { meta: `${String(upscaleLongSide(size, Math.max(only.width, only.height)))} px` }
        : {}),
    })),
    ...(scales.length === 0 ? [] : (['sep'] as const)),
    {
      value: LONG_SIDE_ROW,
      label: '',
      icon: 'upscale',
      field: {
        label: longSideWords().label,
        placeholder: longSideWords().label,
        inputmode: 'numeric',
        maxlength: String(UPSCALE_MAX_SIDE).length,
        check: longSideWords().check,
        save,
      },
    },
  ];
}
