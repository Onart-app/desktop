import { FolderPathSchema, REPORT_DOWNLOAD_PATH } from '@onart/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';

import { useRemoteRights } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  isLoopbackHost,
  parentFolder,
  shellBridge,
  startDownload,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { reportLine, reportRows, reportSum } from './report-view.ts';
import { refusalOf } from './transfer-view.ts';

import type { ReportPreview, ReportStatus } from '@onart/contracts';

/** The open ask of the report: the button it hangs from, what the studio says the file would hold, the folder a browser tab types, and whether the act has started. */
interface ReportAsk {
  readonly anchor: HTMLElement | null;
  readonly preview: ReportPreview;
  /** The folder a browser tab on the PC types for the file; empty is the PC's Downloads. */
  folder: string;
  busy: boolean;
}

/** The folder the file is written to: the app's dialog, a tab's typed one, `undefined` for Downloads (or for a device that is not this PC), `null` for a cancelled dialog. */
async function folderOf(pc: boolean, typed: string): Promise<string | undefined | null> {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return pc && typed.trim() !== '' ? typed.trim() : undefined;
  }
  try {
    return await bridge.pickFolder('transfer');
  } catch {
    showToast({ text: w().common.folderPickerFailed, failed: true });
    return null;
  }
}

/**
 * Where the report stands (`report.status`, kept by the studio's events alone: the answer of the call that starts one can reach a page after the event that ended it) and the file a device that is not this PC waits for: once the
 * studio has it, the browser downloads it, and only the device that asked does.
 */
function useReportStatus(pc: boolean) {
  const { orpc } = useStudioApi();
  const status = useQuery(orpc.report.status.queryOptions());
  /** This device asked for a download and waits for the studio's file. */
  const awaiting = ref(false);

  /** Hands the browser the file once the studio has it, when this device is the one that asked. */
  function follow(now: ReportStatus | undefined): void {
    if (!awaiting.value || now === undefined) {
      return;
    }
    if (now.state === 'done' && now.download !== null) {
      awaiting.value = false;
      startDownload(`${REPORT_DOWNLOAD_PATH}/${now.download}`);
    } else if (now.state === 'failed' || now.state === 'done') {
      awaiting.value = false;
    }
  }
  watch(() => status.data.value, follow);

  const doneFile = computed(() => {
    const now = status.data.value;
    return now?.state === 'done' && now.download === null ? now.file.win : null;
  });

  return {
    status,
    awaiting,
    line: computed(() => reportLine(status.data.value)),
    /** The done line can show its file in its folder: this PC, a file written to a folder of it. */
    canReveal: computed(() => pc && doneFile.value !== null),
    doneFile,
  };
}

/**
 * The support report's row: where the last report stands, the ask a press opens over what the file would hold (`report.preview`), the export itself and the way to the file. On this PC the window asks
 * for a folder through the app's dialog and a browser tab types one (empty: Downloads); another device names none and its browser downloads the file. A device without the settings right is drawn the
 * row's title and fact only (`allowed`).
 */
export function useReport() {
  const { client } = useStudioApi();
  const remote = useRemoteRights();
  const pc = isLoopbackHost(window.location.hostname);
  const typed = pc && shellBridge() === undefined;
  const reads = useReportStatus(pc);
  const ask = ref<ReportAsk | null>(null);

  const running = computed(
    () => reads.status.data.value?.state === 'running' || ask.value?.busy === true,
  );
  const ready = computed(() => {
    const one = ask.value;
    if (one === null || one.busy) {
      return false;
    }
    return !typed || one.folder.trim() === '' || FolderPathSchema.safeParse(one.folder).success;
  });

  /** Reads what the file would hold, then opens the ask over it. */
  async function press(anchor: HTMLElement | null): Promise<void> {
    try {
      ask.value = reactive<ReportAsk>({
        anchor,
        preview: await client.report.preview(),
        folder: '',
        busy: false,
      });
    } catch (error) {
      showToast(refusalOf(error));
    }
  }

  /** The ask's «Експорт»: asks for the folder where there is a dialog, starts the act and closes the ask; a cancelled dialog writes nothing. */
  async function confirm(): Promise<void> {
    const one = ask.value;
    if (one === null || !ready.value) {
      return;
    }
    one.busy = true;
    try {
      const folder = await folderOf(pc, one.folder);
      if (folder !== null) {
        reads.awaiting.value = !pc;
        await client.report.export(folder === undefined ? {} : { folder });
      }
      ask.value = null;
    } catch (error) {
      reads.awaiting.value = false;
      one.busy = false;
      showToast(refusalOf(error));
    }
  }

  /** «Показати в теці»: the studio opens the folder the file lies in (the window and a tab on the PC are the same PC). */
  async function reveal(): Promise<void> {
    const folder = reads.doneFile.value === null ? null : parentFolder(reads.doneFile.value);
    if (folder === null) {
      return;
    }
    try {
      await client.settings.openFolder({ path: folder });
    } catch {
      showToast({ text: w().web.features.frameActions.revealFailed, failed: true });
    }
  }

  return {
    allowed: computed(() => remote.door('settings').open),
    typed,
    ask,
    rows: computed(() => (ask.value === null ? [] : reportRows(ask.value.preview))),
    sum: computed(() => (ask.value === null ? [] : reportSum(ask.value.preview))),
    ready,
    running,
    line: reads.line,
    canReveal: reads.canReveal,
    press,
    confirm,
    reveal,
    close: () => {
      ask.value = null;
    },
  };
}
