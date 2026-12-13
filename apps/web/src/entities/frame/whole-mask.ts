import { wholeFrameMask } from '@onart/contracts';

import type { AssetId, Frame } from '@onart/contracts';
import type { StudioClient } from '../../shared/api/index.ts';

/**
 * Uploads the mask that covers the whole of `frame` (`wholeFrameMask`) as an asset of the frame's project, for a «Деталізувати» that
 * runs in a mask mode. The studio makes it per request; the same bytes are one asset, and it is no picture of the person's.
 */
export async function uploadWholeMask(client: StudioClient, frame: Frame): Promise<AssetId> {
  const png = wholeFrameMask(frame.width, frame.height);
  const file = new File([png], 'mask.png', { type: 'image/png' });
  return (await client.assets.upload({ projectId: frame.projectId, file })).id;
}
