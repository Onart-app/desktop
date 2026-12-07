import type { hubSlot as ukSibling } from '../../../../uk/web/shared/lib/hub-slot.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/hub-slot`. */
export const hubSlot = {
  queued: 'queued',
  failed: 'failed',
  progress: (received: string, total: string): string => `${received} of ${total}`,
} satisfies Words<typeof ukSibling>;
