import { isRecord } from '@onart/contracts';
import { computed, ref } from 'vue';

import { useFoldersStatus, useSettings } from '../../../entities/settings/index.ts';
import { useSettingActs, useStudioApi } from '../../../shared/api/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import {
  invalidFolderLine,
  pathReasonLine,
  samePath,
  shellBridge,
  tidyPath,
} from '../../../shared/lib/index.ts';
import { showToast } from '../../../shared/ui/index.ts';
import { placeBelow, rootIn } from '../../../widgets/c-settings-folders/index.ts';
import { bytesToFetch } from './local-install-view.ts';

import type { FolderFacts, FolderProblem, PartFact } from './local-install-view.ts';
import type { FolderRoom } from '@onart/contracts';

/** A pick the studio refused, kept in the row in place of the folder in force. */
interface Refused {
  path: string;
  free: number | null;
  problem: FolderProblem;
}

/** The line of a refused call: the folder judge's word, else that the studio did not answer. */
function lineOf(error: unknown, typed: string): FolderProblem {
  const data = isRecord(error) && isRecord(error.data) ? error.data : {};
  return { kind: 'rule', line: invalidFolderLine(data, typed) ?? w().common.backendSilent };
}

/** What the studio says against a pick (`folders.room`'s refusal, else the room for `need`); null when the folder holds. */
function problemOf(room: FolderRoom, to: string, need: number): FolderProblem | null {
  const { refusal } = room;
  if (refusal?.kind === 'not-writable') {
    return { kind: 'write' };
  }
  if (refusal?.kind === 'too-long') {
    return { kind: 'long' };
  }
  if (refusal !== undefined) {
    const line = pathReasonLine(refusal.reason, refusal.what, to) ?? w().common.backendSilent;
    return { kind: 'rule', line };
  }
  return room.free !== null && need > room.free ? { kind: 'room' } : null;
}

/**
 * The folder for the engines and the models of the first screen: the one in force with the room on its drive, and its change through
 * the system's folder dialog (the PC's window only). A pick is judged before anything is written (`folders.room`: the folder rules,
 * a folder nothing can be written in, a path too long for the engine, the room for what is left to fetch); one that holds is written
 * live by `settings.set` (the models and the engines each in their place below it), one that does not stays in the row with its cause
 * and the folder in force is left as it was. `parts` are read at the pick, so the room is judged for what is left to fetch.
 */
export function useInstallFolder(parts: () => readonly PartFact[]) {
  const settings = useSettings();
  const atRest = useFoldersStatus();
  const { client } = useStudioApi();
  const acts = useSettingActs();
  const refused = ref<Refused | null>(null);
  const picking = ref(false);

  const inForce = computed(() => {
    const root = rootIn(settings.data.value?.pathsInForce);
    return root === undefined ? undefined : tidyPath(root);
  });

  // the models and the engines in no common folder (they were set apart by hand): the row shows the models' folder as a fact, nothing to change here
  const shown = computed(() => {
    const models = settings.data.value?.pathsInForce.models;
    return inForce.value ?? (models === undefined ? undefined : tidyPath(models));
  });

  const facts = computed<FolderFacts | null>(() => {
    const kept = refused.value;
    if (shown.value === undefined) {
      return null;
    }
    return {
      path: kept?.path ?? shown.value,
      free: kept === null ? (atRest.data.value?.models?.free ?? null) : kept.free,
      refused: kept?.problem ?? null,
      picking: picking.value,
      canPick: inForce.value !== undefined && shellBridge() !== undefined,
    };
  });

  /** Writes a pick that holds, or keeps it in the row with the studio's refusal. */
  async function write(to: string, free: number | null): Promise<void> {
    const places = placeBelow(settings.data.value?.pathsInForce, to);
    if (places === undefined) {
      return;
    }
    try {
      await acts.act({ paths: places }, w().common.folderChanged, { absent: '' });
      refused.value = null;
    } catch (error) {
      refused.value = { path: to, free, problem: lineOf(error, to) };
    }
  }

  /** Judges a picked folder and writes it when it holds. */
  async function judge(chosen: string): Promise<void> {
    const to = tidyPath(chosen);
    let room: FolderRoom;
    try {
      room = await client.folders.room({ kind: 'root', to });
    } catch (error) {
      refused.value = { path: to, free: null, problem: lineOf(error, to) };
      return;
    }
    const problem = problemOf(room, to, bytesToFetch(parts()));
    if (problem !== null) {
      refused.value = { path: to, free: room.free, problem };
    } else if (inForce.value !== undefined && samePath(to, inForce.value)) {
      refused.value = null;
    } else {
      await write(to, room.free);
    }
  }

  /** Opens the system's folder dialog and judges what it brings; a cancelled dialog changes nothing. */
  async function change(): Promise<void> {
    const bridge = shellBridge();
    if (bridge === undefined || picking.value) {
      return;
    }
    picking.value = true;
    try {
      let chosen: string | null = null;
      try {
        chosen = await bridge.pickFolder('root');
      } catch {
        // the dialog itself failed: the user is told, and nothing was picked
        showToast({ text: w().common.folderPickerFailed, failed: true });
      }
      if (chosen !== null) {
        await judge(chosen);
      }
    } finally {
      picking.value = false;
    }
  }

  return { facts, change };
}
