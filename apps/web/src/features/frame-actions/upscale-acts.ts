import { UPSCALE_MAX_SIDE } from '@onart/contracts';

import { splitBySize } from '../../entities/frame/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { framesWord } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { FrameId, UpscaleSize } from '@onart/contracts';
import type { useApiActions } from './api-actions.ts';

/** What the toast says of the frames a size leaves out: «Пропущено 2 кадри: довга сторона вже від 3000 px»; undefined when none was left out. */
function skippedWords(
  size: UpscaleSize,
  { small, big }: { small: number; big: number },
): string | undefined {
  const words = w().web.features.frameActions;
  const reasons = [
    ...(small > 0 && 'longSide' in size
      ? [words.skippedLongSide(framesWord(small).toLowerCase(), size.longSide)]
      : []),
    ...(big > 0 ? [words.skippedTooBig(framesWord(big).toLowerCase(), UPSCALE_MAX_SIDE)] : []),
  ];
  return reasons.length === 0 ? undefined : reasons.join('. ');
}

/**
 * «Збільшити…» over the given frames as one act: a frame the size has nothing to do on (a typed side at or below its own, a result past
 * what the resize takes) is left out and one toast says how many and why, so a selection that has some is not refused whole.
 */
export const upscaleToOn =
  (
    api: Pick<ReturnType<typeof useApiActions>, 'postProcessMany'>,
    sizeOf: (id: FrameId) => { width: number; height: number } | undefined,
  ) =>
  (ids: readonly FrameId[], size: UpscaleSize): void => {
    const { fit, small, big } = splitBySize(ids, size, sizeOf);
    const skipped = skippedWords(size, { small, big });
    if (skipped !== undefined) {
      showToast({ text: skipped });
    }
    if (fit.length > 0) {
      void api.postProcessMany(fit, 'upscale', size);
    }
  };
