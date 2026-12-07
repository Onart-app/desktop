import { w } from '../../shared/i18n/index.ts';
import { copyImage as writeImage, frameFileUrl } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { FrameId } from '@onart/contracts';

/**
 * Puts the frame's picture on the clipboard as a PNG (`?format=png`: the server transcodes an imported JPEG or WebP)
 * and says so in a toast. It must be reached synchronously from the key or the click: `writeImage` calls
 * `clipboard.write` before its first await, with the PNG as a promise, so the user activation outlives the fetch.
 */
export async function copyFramePicture(id: FrameId): Promise<void> {
  const copied = await writeImage(async () => {
    const response = await fetch(frameFileUrl(id, { format: 'png' }));
    if (!response.ok) {
      throw new Error(`The studio answered ${String(response.status)} for the frame's PNG`);
    }
    return new Blob([await response.blob()], { type: 'image/png' });
  });
  showToast({
    text: copied
      ? w().web.features.frameActions.imageCopied
      : w().web.features.frameActions.copyFailed,
  });
}
