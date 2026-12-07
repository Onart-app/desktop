import { w } from '../../shared/i18n/index.ts';
import { formatFileSize } from '../../shared/lib/index.ts';

const words = () => w().web.entities.downloads;

/** The words of the downloads that ended without their file: the list's head, the buttons of a row and the question before a delete. Each is read at use, so a switch of language reaches it. */
export const ENDED_WORDS = {
  /** The head over the `.part` files of stopped downloads. */
  get leftovers(): string {
    return words().leftovers;
  },
  /** A leftover's button: the download goes on from the bytes already on disk. */
  get resume(): string {
    return words().resume;
  },
  /** A leftover's delete. */
  get delete() {
    return w().common.delete;
  },
  /** The toast when a failure could not be dismissed. */
  get dismissFailed(): string {
    return words().dismissFailed;
  },
  /** The toast when a leftover could not be deleted. */
  get deleteFailed() {
    return w().common.deleteFailed;
  },
};

/** The question before a leftover goes: its name and the bytes it frees («Видалити Qwen-Image — 4,2GB?»). */
export function deleteQuestion(name: string, received: number): string {
  return `${ENDED_WORDS.delete} ${name} — ${formatFileSize(received)}?`;
}
