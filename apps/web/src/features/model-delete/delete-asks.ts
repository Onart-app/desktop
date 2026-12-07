import { refusalData, useConfirmAsk } from '../../shared/lib/index.ts';

/** What the ask names: the file the Recycle Bin cannot hold, and its size when the refusal said it. */
export interface ForGoodFile {
  readonly name: string;
  readonly bytes: number | null;
}

/** What the shared-file ask names: the file, and the other installed models that need it (what it breaks). */
interface SharedFile {
  readonly name: string;
  readonly models: readonly string[];
}

/**
 * The file a delete was refused for because the drive's Recycle Bin cannot hold it (`recycle-too-big`, `recycle-off`), as the ask names
 * it; null for any other refusal, which keeps its toast. `fallback` names the file when the refusal does not.
 */
export function recycleRefusal(error: unknown, fallback: string): ForGoodFile | null {
  const data = refusalData(error);
  if (typeof data !== 'object' || data === null || !('reason' in data)) {
    return null;
  }
  if (data.reason !== 'recycle-too-big' && data.reason !== 'recycle-off') {
    return null;
  }
  const files: unknown = 'files' in data ? data.files : undefined;
  const name: unknown = Array.isArray(files) ? files[0] : undefined;
  const bytes = 'bytes' in data && typeof data.bytes === 'number' ? data.bytes : null;
  return { name: typeof name === 'string' ? name : fallback, bytes };
}

/**
 * The one question of a delete of his file the Recycle Bin cannot hold: the host draws a `c-confirm` over `open` and `file`, the delete
 * awaits `ask(file)`. «Видалити» is `confirm()`; «Скасувати», Esc and a press outside close `open` with no answer, which is a no. One
 * question at a time: a new ask answers the open one no. Call it in `setup`.
 */
export function useForGoodAsk() {
  const { open, subject, ask, setOpen, confirm } = useConfirmAsk<ForGoodFile>({
    name: '',
    bytes: null,
  });
  // `ask(file)` asks whether `file` goes for good; resolves true only on «Видалити»
  return { open, file: subject, ask, setOpen, confirm };
}

/**
 * The one question before a file other installed models need is deleted, naming them: `ask(file)` resolves true only on «Видалити»,
 * after which the delete is sent forced. The same mechanic as {@link useForGoodAsk}, drawn by the same host (`c-delete-asks`).
 */
export function useSharedAsk() {
  const { open, subject, ask, setOpen, confirm } = useConfirmAsk<SharedFile>({
    name: '',
    models: [],
  });
  return { open, file: subject, ask, setOpen, confirm };
}
