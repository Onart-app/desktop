import { FolderPathSchema } from '@onart/contracts';
import { reactive } from 'vue';

import { importFoot } from './transfer-view.ts';

import type {
  TransferGalleryPreview,
  TransferSettingsPreview,
  WorkspaceId,
} from '@onart/contracts';

/** The four acts. */
export type AskKind = 'export-settings' | 'export-gallery' | 'import-settings' | 'import-gallery';

/** The open ask: what a press on one of the four buttons is asking, and what the user has said so far. */
export interface Ask {
  readonly kind: AskKind;
  /** The button the ask hangs from. */
  readonly anchor: HTMLElement;
  /** Whether the settings file carries the keys. */
  secrets: boolean;
  /** The folder a browser tab types for the file to be written; empty is the PC's Downloads. */
  folder: string;
  /** The file an import reads: typed in a browser tab, chosen in the app. */
  file: string;
  /** What the file says it would do, once it is read. */
  settings: TransferSettingsPreview | null;
  gallery: TransferGalleryPreview | null;
  /** The ticked workspaces' ids. */
  ticked: Set<WorkspaceId>;
  busy: boolean;
}

/** Whether `text` is a path the studio takes (a Windows absolute one). */
const isPath = (text: string): boolean => FolderPathSchema.safeParse(text).success;

/** A new ask for `kind` hanging from `anchor`, with what the caller already knows. */
export const newAsk = (kind: AskKind, anchor: HTMLElement, known: Partial<Ask> = {}): Ask =>
  reactive<Ask>({
    kind,
    anchor,
    secrets: false,
    folder: '',
    file: '',
    settings: null,
    gallery: null,
    ticked: new Set<WorkspaceId>(),
    busy: false,
    ...known,
  });

/** Whether an import has not read its file yet (a browser tab types the path first). */
export const isReading = (one: Ask): boolean =>
  one.kind.startsWith('import') && one.settings === null && one.gallery === null;

/**
 * Whether the ask's main button can act now: an export needs a workspace ticked (the gallery's) and, in a browser tab, a folder that is
 * empty (Downloads) or a path; an import needs a path to read, then, for a gallery, a workspace ticked and the room for them.
 */
export function askReady(one: Ask | null, typed: boolean): boolean {
  if (one === null || one.busy) {
    return false;
  }
  const folderOk = !typed || one.folder.trim() === '' || isPath(one.folder);
  const room = one.gallery === null ? undefined : importFoot(one.gallery, one.ticked);
  const rules: Record<Ask['kind'], boolean> = {
    'export-settings': folderOk,
    'export-gallery': folderOk && one.ticked.size > 0,
    'import-settings': !isReading(one) || isPath(one.file),
    'import-gallery': isReading(one)
      ? isPath(one.file)
      : room !== undefined && room !== null && !room.short,
  };
  return rules[one.kind];
}
