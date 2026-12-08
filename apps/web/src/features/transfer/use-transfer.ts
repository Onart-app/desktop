import { computed, ref } from 'vue';

import { useGalleryMoving } from '../../entities/gallery-move/index.ts';
import {
  useNoteTransfer,
  useTransferContents,
  useTransferStatus,
} from '../../entities/transfer/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { fileShellBridge, isLoopbackHost, shellBridge } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { askReady, isReading, newAsk } from './transfer-ask.ts';
import {
  cellsOf,
  galleryFacts,
  galleryLine,
  refusalOf,
  settingsSavedLine,
} from './transfer-view.ts';

import type { Ask, AskKind } from './transfer-ask.ts';
import type { TransferLine } from './transfer-view.ts';
import type { WorkspaceId } from '@onart/contracts';

type ExportKind = 'export-settings' | 'export-gallery';
type ImportKind = 'import-settings' | 'import-gallery';

/** What the studio says about the gallery's export or import and about what it would export, for the rows. */
function useTransferReads() {
  const pc = isLoopbackHost(window.location.hostname);
  const status = useTransferStatus(() => pc);
  const contents = useTransferContents(() => pc);
  const moving = useGalleryMoving();

  return {
    pc,
    contents,
    running: computed(() => status.data.value?.state === 'running'),
    blocked: computed(() => (moving.value ? w().web.features.transfer.refused.moving : null)),
    line: computed(() => galleryLine(status.data.value)),
    facts: computed(() => galleryFacts(contents.data.value)),
    workspaces: computed(() => contents.data.value?.workspaces ?? []),
  };
}

/** How a press on one of the four buttons opens its ask: an export at once, an import after the file is read (picked in the app, typed in a tab). */
function useAskOpening(ask: { value: Ask | null }, reads: ReturnType<typeof useTransferReads>) {
  const { client } = useStudioApi();
  const open = (kind: AskKind, anchor: HTMLElement, known: Partial<Ask> = {}): void => {
    ask.value = newAsk(kind, anchor, known);
  };

  async function pressExport(kind: ExportKind, anchor: HTMLElement): Promise<void> {
    if (kind === 'export-settings') {
      open(kind, anchor);
      return;
    }
    const list = reads.contents.data.value ?? (await reads.contents.refetch()).data;
    open(kind, anchor, { ticked: new Set((list?.workspaces ?? []).map((one) => one.id)) });
  }

  /** Reads the file's own account of itself and opens the ask over it, or tells why it cannot. */
  async function read(kind: ImportKind, file: string, anchor: HTMLElement): Promise<void> {
    try {
      if (kind === 'import-settings') {
        open(kind, anchor, { file, settings: await client.transfer.previewSettings({ file }) });
      } else {
        const gallery = await client.transfer.previewGallery({ file });
        open(kind, anchor, {
          file,
          gallery,
          ticked: new Set(gallery.workspaces.map((one) => one.id)),
        });
      }
    } catch (error) {
      showToast(refusalOf(error));
    }
  }

  async function pressImport(kind: ImportKind, anchor: HTMLElement): Promise<void> {
    const bridge = fileShellBridge();
    if (bridge === undefined) {
      open(kind, anchor);
      return;
    }
    try {
      const file = await bridge.pickFile('transfer');
      if (file !== null) {
        await read(kind, file, anchor);
      }
    } catch {
      showToast({ text: w().common.folderPickerFailed, failed: true });
    }
  }

  /** The first step of an import in a browser tab: reads the typed file. */
  async function next(one: Ask): Promise<void> {
    ask.value = null;
    await read(
      one.kind === 'import-settings' ? 'import-settings' : 'import-gallery',
      one.file.trim(),
      one.anchor,
    );
  }

  return { pressExport, pressImport, next };
}

/** The acts the ask's main button runs, by the ask's kind, and the stop of a running gallery act. */
function useAskActs(
  reads: ReturnType<typeof useTransferReads>,
  settingsLine: { value: TransferLine },
) {
  const { client } = useStudioApi();
  const note = useNoteTransfer();

  /** The folder an export writes to: the app's dialog, a browser's typed one, `undefined` for the PC's Downloads, `null` for a cancelled dialog. */
  async function folderOf(one: Ask): Promise<string | undefined | null> {
    const bridge = shellBridge();
    if (bridge === undefined) {
      return one.folder.trim() === '' ? undefined : one.folder.trim();
    }
    try {
      return await bridge.pickFolder('transfer');
    } catch {
      showToast({ text: w().common.folderPickerFailed, failed: true });
      return null;
    }
  }
  const where = (folder: string | undefined): { folder?: string } =>
    folder === undefined ? {} : { folder };
  /** The ticked workspaces when they are not all of them (absent: all). */
  const chosen = (one: Ask, all: number): { workspaces?: WorkspaceId[] } =>
    one.ticked.size === all ? {} : { workspaces: [...one.ticked] };

  const acts: Record<AskKind, (one: Ask) => Promise<void>> = {
    'export-settings': async (one) => {
      const folder = await folderOf(one);
      if (folder !== null) {
        const written = await client.transfer.exportSettings({
          secrets: one.secrets,
          ...where(folder),
        });
        settingsLine.value = settingsSavedLine(written.bytes, written.file.win);
      }
    },
    'export-gallery': async (one) => {
      const folder = await folderOf(one);
      if (folder !== null) {
        note(
          await client.transfer.exportGallery({
            ...chosen(one, reads.workspaces.value.length),
            ...where(folder),
          }),
        );
      }
    },
    'import-settings': async (one) => {
      await client.transfer.importSettings({ file: one.file });
      settingsLine.value = { kind: 'none' };
      // the settings and the libraries on screen follow the studio's `settings.changed` and `library.changed`
      showToast({ text: w().web.features.transfer.done.settingsImported });
    },
    'import-gallery': async (one) => {
      note(
        await client.transfer.importGallery({
          file: one.file,
          ...chosen(one, one.gallery?.workspaces.length ?? 0),
        }),
      );
    },
  };

  async function stop(): Promise<void> {
    try {
      note(await client.transfer.cancel());
    } catch (error) {
      showToast(refusalOf(error));
    }
  }

  return { acts, stop };
}

/**
 * The four acts of «Перенести на інший ПК»: export and import of the settings and of a gallery. The PC's own: another device reads the
 * cells' facts only (`pc` false); `cells` are the two kinds as the row draws them. One ask at a time (`ask`); a press opens it, in the app an import picks its file first through the
 * shell's open-file dialog and an export picks its folder when the ask is confirmed; in a browser tab the paths are typed in the ask.
 * The settings acts end at once (a line under the row), the gallery's run as a studio job that `line` follows, `stop` ends it.
 */
export function useTransfer() {
  const reads = useTransferReads();
  const ask = ref<Ask | null>(null);
  const settingsLine = ref<TransferLine>({ kind: 'none' });
  const opening = useAskOpening(ask, reads);
  const { acts, stop } = useAskActs(reads, settingsLine);
  const ready = computed(() => askReady(ask.value, shellBridge() === undefined));
  const cells = computed(() =>
    cellsOf({
      settingsLine: settingsLine.value,
      galleryFacts: reads.facts.value,
      galleryLine: reads.line.value,
      running: reads.running.value,
      blocked: reads.blocked.value,
    }),
  );

  /** The ask's main button: the act itself (a typed import's first step reads the file instead). */
  async function confirm(): Promise<void> {
    const one = ask.value;
    if (one === null || !ready.value) {
      return;
    }
    if (isReading(one)) {
      await opening.next(one);
      return;
    }
    one.busy = true;
    try {
      await acts[one.kind](one);
      ask.value = null;
    } catch (error) {
      one.busy = false;
      showToast(refusalOf(error));
    }
  }

  return {
    ...reads,
    ask,
    settingsLine,
    cells,
    ready,
    pressExport: opening.pressExport,
    pressImport: opening.pressImport,
    confirm,
    close: () => {
      ask.value = null;
    },
    stop,
  };
}
