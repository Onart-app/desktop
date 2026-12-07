import { w } from '../../shared/i18n/index.ts';
import { useQuery } from '@tanstack/vue-query';

import { useEnvironment } from '../../entities/environment/index.ts';
import { useFoldersStatus } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { samePath, shellBridge } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { projectsIn } from './folders-view.ts';

import type { FolderCalls } from './folder-calls.ts';
import type { FoldersContext } from './folders-context.ts';
import type { FolderKey } from './folders-view.ts';
import type { FoldersStatus, Project } from '@onart/contracts';

/**
 * Whether committing `text` into `key` changes nothing: it is the stored folder, the choice already waiting, or the folder in force
 * typed again (another case, a trailing slash) while nothing is stored, so the default is not replaced by a spelling of itself.
 */
function isNoChange(ctx: FoldersContext, key: FolderKey, text: string): boolean {
  const stored = ctx.configured(key);
  // the Onart folder is no setting that can be forgotten: an emptied field is taken back
  if (key === 'root' && text === '') {
    return true;
  }
  const waiting = ctx.choice.value;
  if (waiting?.key === key && samePath(text, waiting.to)) {
    return true;
  }
  if (stored === '' && text !== '' && samePath(text, ctx.inForce(key))) {
    return true;
  }
  return text === stored || (text !== '' && stored !== '' && samePath(text, stored));
}

/** Whether Esc has something to take back in this folder (else it closes the page). */
const hasEdit = (ctx: FoldersContext, key: FolderKey): boolean =>
  ctx.drafts[key] !== ctx.configured(key) ||
  ctx.refusals[key] !== null ||
  ctx.choice.value?.key === key;

/** What `somethingToMove` reads from the studio. */
interface MoveReads {
  projects: () => Promise<Project[]>;
  folders: () => Promise<FoldersStatus>;
  /** What a move of the models or engine folder to `to` would weigh (`folders.room`); `null` when the studio cannot tell. */
  weight: (key: 'models' | 'engine' | 'root', to: string) => Promise<number | null>;
  /**
   * Whether the engines' root holds nothing of ours: ComfyUI is not installed (its move rebuilds an installed engine at the target)
   * and llama.cpp is not there either (its folder moves with the root); false while either is unknown.
   */
  engineAbsent: () => Promise<boolean>;
}

/**
 * What a move of the Onart folder would take along: the models and the engine (an engine that is not installed counts for nothing).
 * Anything known to weigh asks; a weight not known yet is asked of the studio, and one it cannot tell asks the user rather than
 * leaving files behind.
 */
async function rootSomethingToMove(
  to: string,
  read: MoveReads,
): Promise<{ projects: number | null } | undefined> {
  const status = await read.folders();
  const engine = (await read.engineAbsent()) ? undefined : status.engine;
  const weights = [status.models?.bytes, engine?.bytes];
  if (weights.some((bytes) => bytes !== undefined && bytes !== null && bytes > 0)) {
    return { projects: null };
  }
  if (!weights.includes(null)) {
    return undefined;
  }
  try {
    const weight = await read.weight('root', to);
    return weight === 0 ? undefined : { projects: null };
  } catch {
    return { projects: null };
  }
}

/**
 * What a move of `key` would take along: the count of projects lying in the gallery in force, or `null` for a folder whose files are
 * weighed by the studio; `undefined` when nothing of ours lies there (no fact, an empty weight, a folder that is not there, an engine
 * folder with no engine in it). A weight the background weighing has not brought yet (`null`) is asked of the studio at once, and a
 * studio that cannot answer leaves the question to the user.
 */
async function somethingToMove(
  key: FolderKey,
  gallery: string,
  to: string,
  read: MoveReads,
): Promise<{ projects: number | null } | undefined> {
  if (key === 'gallery') {
    const count = projectsIn(await read.projects(), gallery);
    return count === 0 ? undefined : { projects: count };
  }
  if (key === 'root') {
    return rootSomethingToMove(to, read);
  }
  const fact = (await read.folders())[key];
  if (fact === undefined || fact.bytes === 0) {
    return undefined;
  }
  if (key === 'engine' && (await read.engineAbsent())) {
    return undefined;
  }
  if (fact.bytes === null) {
    try {
      const weight = await read.weight(key, to);
      return weight === null || weight === 0 ? undefined : { projects: null };
    } catch {
      return { projects: null };
    }
  }
  return { projects: null };
}

/** What the ask reads from the studio: the cached queries first, the call itself while a query is cold. */
function useMoveReads(): MoveReads {
  const { client, orpc } = useStudioApi();
  const projects = useQuery(orpc.projects.list.queryOptions());
  const atRest = useFoldersStatus();
  const environment = useEnvironment();
  return {
    projects: async () => projects.data.value ?? (await client.projects.list()),
    folders: async () => atRest.data.value ?? (await client.settings.folders()),
    weight: async (kind, to) => (await client.folders.room({ kind, to })).bytes,
    engineAbsent: async () => {
      const status =
        environment.data.value ??
        // an unanswered status says nothing: the engine is then taken for present and the user is asked
        (await client.environment.status().catch(() => undefined));
      return status?.state === 'not-installed' && status.llama?.state === 'not-supplied';
    },
  };
}

/**
 * Editing the three fields: a commit (focus leaves the field, Enter, a pick), taking an edit back (Esc) and
 * the app's folder dialog. A commit sends nothing when the text is the stored folder; an empty text forgets the folder;
 * a folder with something in it to move asks once (`ctx.choice`: the gallery's projects, the files of the models or the engine);
 * every folder with nothing to move is written at once, with a toast whose «Скасувати» points it back.
 */
export function useFolderEdits(ctx: FoldersContext, calls: FolderCalls) {
  const reads = useMoveReads();
  const inflight = new Set<FolderKey>();

  /** Asks the user when the new folder has something to move; false when the folder can simply be written. */
  async function askedAboutMove(key: FolderKey, text: string): Promise<boolean> {
    if (text === '' || samePath(text, ctx.inForce(key))) {
      return false;
    }
    const found = await somethingToMove(key, ctx.inForce('gallery'), text, reads);
    if (found === undefined) {
      return false;
    }
    // one ask at a time: another row's unanswered one is taken back
    const before = ctx.choice.value;
    if (before !== null && before.key !== key) {
      revert(before.key);
    }
    ctx.choice.value = { key, to: text, projects: found.projects };
    await calls.focusChoice();
    return true;
  }

  /** A commit of `key`'s draft. */
  async function commit(key: FolderKey): Promise<void> {
    const text = ctx.drafts[key].trim();
    if (ctx.movingOf(key) || inflight.has(key)) {
      return;
    }
    if (isNoChange(ctx, key, text)) {
      // the choice stays only for the text it names; the stored folder typed back drops it
      const choice = ctx.choice.value?.key === key ? ctx.choice.value : null;
      if (choice === null || !samePath(text, choice.to)) {
        revert(key);
      }
      return;
    }
    inflight.add(key);
    ctx.refusals[key] = null;
    try {
      if (await askedAboutMove(key, text)) {
        return;
      }
      if (ctx.choice.value?.key === key) {
        ctx.choice.value = null;
      }
      // a folder with nothing to move asks nothing: it applies at once and the toast takes it back
      await calls.setPath(key, text);
    } finally {
      inflight.delete(key);
    }
  }

  /** Takes back an unsent edit, a refusal or the choice. */
  function revert(key: FolderKey): void {
    ctx.choice.value = ctx.choice.value?.key === key ? null : ctx.choice.value;
    ctx.drafts[key] = ctx.configured(key);
    ctx.refusals[key] = null;
  }

  /** Esc on a field or its choice: takes the edit back and keeps the page open. */
  function onEscape(key: FolderKey, event: KeyboardEvent): void {
    if (hasEdit(ctx, key)) {
      revert(key);
      event.preventDefault();
    }
  }

  /** The app's folder dialog; a cancelled one does nothing, a chosen one commits like Enter. */
  async function pick(key: FolderKey): Promise<void> {
    const bridge = shellBridge();
    if (bridge === undefined) {
      return;
    }
    let chosen: string | null;
    try {
      chosen = await bridge.pickFolder(key);
    } catch {
      showToast({ text: w().common.folderPickerFailed, failed: true });
      return;
    }
    if (chosen !== null) {
      ctx.drafts[key] = chosen;
      await commit(key);
    }
  }

  /** A press from outside the row: the shell's dialog at once, or, with no shell, the row's own field to edit in place. */
  const change = (key: FolderKey): Promise<void> =>
    shellBridge() === undefined ? calls.focusField(key) : pick(key);

  return { commit, onEscape, pick, change };
}
