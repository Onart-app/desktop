import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, nextTick, ref, watch } from 'vue';

import { queueBusy } from '../../entities/environment/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { appShellBridge } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { studioDown, checkStep, dataNote, phaseOfFailure, phaseOfVerdict } from './app-view.ts';

import type { DataPhase } from './app-view.ts';
import type { ShellDataFolder } from '../../shared/lib/index.ts';
import type { ComputedRef, Ref } from 'vue';

const NONE: ShellDataFolder = { path: '', changeable: false, root: null };

/** What the row changes: the data folder («Тека даних») or the root it lies in («Тека Onart» of the first run). */
export type DataRowKind = 'data' | 'root';

/** The row's state the calls below read and write. */
interface RowState {
  kind: DataRowKind;
  folder: ComputedRef<ShellDataFolder>;
  draft: Ref<string>;
  phase: Ref<DataPhase>;
  busy: ComputedRef<boolean>;
  /** The row's element, for moving focus. */
  root: () => HTMLElement | null;
  /** The studio now serves the new folder: the folder in use is read again and every query too, and the user is told once. */
  switched: () => Promise<void>;
}

/** Puts the focus on the first enabled button of the confirm line («Відкрити», else «Скасувати») once it is drawn. */
async function focusConfirm({ root }: RowState): Promise<void> {
  await nextTick();
  const buttons = root()?.querySelectorAll<HTMLElement>('[data-app-confirm] button') ?? [];
  [...buttons].find((button) => !(button as HTMLButtonElement).disabled)?.focus();
}

/** Puts the focus back in the field after the confirm that held it went away. */
async function focusField({ root }: RowState): Promise<void> {
  await nextTick();
  root()?.querySelector<HTMLElement>('[data-testid="app-data-field"] input')?.focus();
}

/** Puts the field back to the folder in use and forgets the answer; false when there was nothing to take back (or the studio is opening a folder). */
function revertRow({ folder, draft, phase }: RowState): boolean {
  if (phase.value.kind === 'applying') {
    return false;
  }
  const had = phase.value.kind !== 'idle' || draft.value !== folder.value.path;
  draft.value = folder.value.path;
  phase.value = { kind: 'idle' };
  return had;
}

/** The three steps of a change: the server's read-only judge, the user's confirm, the shell's switch. */
function useDataCalls(state: RowState) {
  const { client } = useStudioApi();
  const { folder, draft, phase, busy } = state;
  /** The text the last check belongs to; a newer text makes an older answer stale. */
  let current = '';
  const stillAsking = (text: string): boolean =>
    current === text && phase.value.kind === 'checking';

  /** Asks the server about the typed folder; `focus` (Enter, the dialog) moves the focus to the confirm when it is a good one. */
  async function check(focus = false): Promise<void> {
    const text = draft.value.trim();
    const step = checkStep(
      { changeable: folder.value.changeable, busy: busy.value, path: folder.value.path },
      text,
      phase.value,
    );
    if (step === 'revert') {
      revertRow(state);
    }
    if (step !== 'ask') {
      return;
    }
    current = text;
    phase.value = { kind: 'checking' };
    try {
      const verdict = await client.settings.dataFolderCheck(
        state.kind === 'root' ? { path: text, root: true } : { path: text },
      );
      if (stillAsking(text)) {
        phase.value = phaseOfVerdict(verdict, text);
        if (phase.value.kind === 'confirm') {
          // the field shows the folder the shell will be asked for (a root's verdict names its data folder: the row shows the root)
          if (state.kind === 'data') {
            draft.value = phase.value.path;
          }
          if (focus) {
            await focusConfirm(state);
          }
        }
      }
    } catch {
      if (stillAsking(text)) {
        phase.value = { kind: 'refused', text: studioDown() };
      }
    }
  }

  /** «Відкрити»: the shell judges the folder again and has the studio serve it in this window; on success the page stays on the studio of the new folder. */
  async function confirm(): Promise<void> {
    const waiting = phase.value;
    const bridge = appShellBridge();
    if (waiting.kind !== 'confirm' || bridge === undefined) {
      return;
    }
    phase.value = { kind: 'applying' };
    try {
      const answer = await bridge.setDataFolder(waiting.path);
      if (answer.ok) {
        await state.switched();
        phase.value = { kind: 'idle' };
      } else {
        phase.value = phaseOfFailure(answer, waiting.path);
      }
    } catch {
      phase.value = { kind: 'failed', text: w().web.widgets.cSettingsApp.dataFolder.notChanged };
    }
  }

  /** The app's folder dialog; a cancelled one does nothing, a chosen one is checked like Enter. */
  async function pick(): Promise<void> {
    const bridge = appShellBridge();
    if (bridge === undefined || busy.value || !folder.value.changeable) {
      return;
    }
    let chosen: string | null;
    try {
      chosen = await bridge.pickFolder(state.kind);
    } catch {
      showToast({ text: w().common.folderPickerFailed, failed: true });
      return;
    }
    if (chosen !== null) {
      draft.value = chosen;
      await check(true);
    }
  }

  return { check, confirm, pick };
}

/**
 * The «Тека даних» row of the «Застосунок» section: the folder the shell runs with (`getDataFolder`), a draft,
 * and the three steps of a change — the server judges the typed path (`settings.dataFolderCheck`, read-only), the user
 * confirms once, the shell judges it again and has the studio serve it in this window (`setDataFolder`). Nothing is moved; the old folder stays.
 * A check runs on Enter, on focus leaving the row and after «Обрати теку»; a stale answer (the text changed meanwhile)
 * is dropped. Exactly one `setDataFolder` per confirm: the phase `applying` ignores a second press.
 */
export function useDataFolder(root: () => HTMLElement | null, kind: DataRowKind = 'data') {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const system = useQuery(orpc.system.status.queryOptions());
  const queueFull = computed(() =>
    system.data.value === undefined ? false : queueBusy(system.data.value.queue),
  );
  const info = useQuery({
    queryKey: ['shell', 'data-folder'],
    queryFn: async (): Promise<ShellDataFolder> =>
      (await appShellBridge()?.getDataFolder()) ?? NONE,
  });
  // the shell's bridge reports the folder it runs with (its own pinned launch included), so there is no guess from the studio's paths
  const shown = computed<ShellDataFolder>(() => info.data.value ?? NONE);
  // the root row stands on the root the shell names, and only where there is one to change
  const folder = computed<ShellDataFolder>(() =>
    kind === 'data'
      ? shown.value
      : {
          ...shown.value,
          path: shown.value.root ?? '',
          changeable: shown.value.changeable && shown.value.root !== null,
        },
  );
  const draft = ref('');
  const phase = ref<DataPhase>({ kind: 'idle' });
  const busy = computed(() => phase.value.kind === 'checking' || phase.value.kind === 'applying');
  const state: RowState = {
    kind,
    folder,
    draft,
    phase,
    busy,
    root,
    switched: async () => {
      showToast({ text: w().web.widgets.cSettingsApp.dataFolder.changed });
      // the projects, frames and settings of this page are the old folder's: the event stream comes back on the new folder's ids
      void queryClient.invalidateQueries();
      await info.refetch();
    },
  };

  watch(
    () => folder.value.path,
    (path) => {
      draft.value = path;
      phase.value = { kind: 'idle' };
    },
    { immediate: true },
  );

  /** Typing is a new question: whatever the last check said no longer applies. */
  function onInput(): void {
    if (phase.value.kind !== 'applying' && phase.value.kind !== 'idle') {
      phase.value = { kind: 'idle' };
    }
  }

  /** Esc: takes back an edit, an answer or the confirm and keeps the page open. */
  function onEscape(event: KeyboardEvent): void {
    if (revertRow(state)) {
      event.preventDefault();
      void focusField(state);
    }
  }

  return {
    info,
    folder,
    draft,
    note: computed(() => dataNote(folder.value.changeable, phase.value, queueFull.value)),
    /** The studio is opening the new folder: the row is frozen. */
    applying: computed(() => phase.value.kind === 'applying'),
    onInput,
    onEscape,
    /** «Скасувати»: the confirm goes away, the field returns to the folder in use and has the focus. */
    cancel: () => {
      revertRow(state);
      void focusField(state);
    },
    ...useDataCalls(state),
  };
}
