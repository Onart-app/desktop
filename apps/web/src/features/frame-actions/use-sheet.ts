import { w } from '../../shared/i18n/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { guarded } from './guarded.ts';
import { useSheetView } from './use-sheet-view.ts';

import type { FrameId } from '@onart/contracts';

/** The bytes of a base64 string. */
const bytesOf = (base64: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

/**
 * «Контактний аркуш» over `ids` in the order given: the studio composes one PNG and keeps none; every device shows it in the viewer
 * (`CSheetViewer`) from the bytes of the answer. A failure is a toast; nothing else shows, and nothing is recorded (there is no
 * frame to take back). Call it in `setup`.
 */
export function useSheet(): (ids: readonly FrameId[]) => Promise<void> {
  const { client } = useStudioApi();
  const view = useSheetView();
  return (ids) =>
    guarded(w().web.features.frameActions.sheetFailed, async () => {
      const { png } = await client.turns.sheet({ frameIds: [...ids] });
      view.show(new Blob([bytesOf(png)], { type: 'image/png' }));
    });
}
