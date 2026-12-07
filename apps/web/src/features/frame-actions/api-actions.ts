import { useQueryClient } from '@tanstack/vue-query';

import { invalidateFrames } from '../../entities/frame/index.ts';
import { missingModelFiles, useMissingFilesToast } from '../../entities/model-files/index.ts';
import { useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  chunks,
  copyText,
  frameFileUrl,
  framesWord,
  recordAct,
  shellBridge,
} from '../../shared/lib/index.ts';
import { showToast, toastEngineMissing } from '../../shared/ui/index.ts';
import { isEngineMissingRefusal, procedureRefusalToast, trashFlip } from './frame-refusal.ts';
import { useWhereabouts } from './frame-where.ts';
import { guarded } from './guarded.ts';
import { useDuplicateFrames } from './use-duplicate.ts';
import { useFavorite } from './use-favorite.ts';
import { useRunProcedure, useRunProcedures } from './use-procedure.ts';
import { useSheet } from './use-sheet.ts';
import { useTrashCall, useTrashFrames } from './use-trash.ts';
import { useVote } from './use-vote.ts';

import { isGeneratedFrame } from '@onart/contracts';

import type {
  Frame,
  FrameId,
  PostProcessKind,
  ProjectId,
  UpscaleSize,
  Vote,
} from '@onart/contracts';

import type { ExportFormat } from '../../shared/lib/index.ts';

/** The row of frames brought back from the trash: «Кадр відновлено», «3 кадри відновлено». */
function restoredText(count: number): string {
  return w().web.features.frameActions.restored(framesWord(count));
}

/** Starts a download of `href` through an `<a>` click. */
function downloadLink(href: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
}

/**
 * The format a frame is saved in: a generated frame is a PNG with the studio's metadata; an own picture (`origin: 'imported'`)
 * goes back as the file the user gave, so a JPEG or WebP is not turned into a PNG (the preview's «Зберегти як…» offers the same first).
 */
function savedFormat(frame: Pick<Frame, 'origin' | 'files'>): ExportFormat {
  if (frame.origin !== 'imported') {
    return 'png';
  }
  const name = frame.files.image.win.toLowerCase();
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) {
    return 'jpeg';
  }
  return name.endsWith('.webp') ? 'webp' : 'png';
}

/**
 * Bringing frames back from the trash, for the owners that ask where first (the gallery and the viewer through `useSelectionActions`,
 * the projects panel when frames are dropped on a workspace). `bringBack` is the call, rethrowing a refusal: to the project each
 * frame came from, or — with `projectId` — all of them into that one. `restore` is the act of the menu and the keys: a refusal is
 * a toast, a success is a row of the history (its undo trashes the frames again). Into a named project it is a toast too, as a
 * move's, saying where they went (`useWhereabouts`: the workspace as well when he does not see them arrive). Call it in `setup`.
 */
export function useRestoreFrames() {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const trashAgain = useTrashCall();
  const whereabouts = useWhereabouts();

  async function bringBack(ids: readonly FrameId[], projectId?: ProjectId): Promise<void> {
    for (const part of chunks(ids)) {
      await client.frames.restore(
        projectId === undefined ? { ids: part } : { ids: part, projectId },
      );
    }
    await invalidateFrames(queryClient, orpc);
  }

  function restore(ids: readonly FrameId[], projectId?: ProjectId): Promise<void> {
    return guarded(w().common.restoreFailed, async () => {
      await bringBack(ids, projectId);
      const flips = {
        frames: ids,
        undo: () => trashFlip(ids.length, () => trashAgain(ids)),
        redo: () => bringBack(ids, projectId),
      };
      if (projectId === undefined) {
        recordAct({ label: restoredText(ids.length), ...flips });
      } else {
        showToast({
          text: `${restoredText(ids.length)}: ${whereabouts(projectId).words}`,
          ...flips,
        });
      }
    });
  }

  return { restore, bringBack };
}

/**
 * The procedures of the gallery's menu and keys: `postProcess` over one frame, `postProcessMany` over a selection as one act
 * (`useRunProcedures`). A refusal is one toast in the words of its cause (`procedureRefusalToast`; the files a procedure lacks come with their download). Call it in `setup`.
 */
function useProcedureActions() {
  const runProcedure = useRunProcedure();
  const runProcedures = useRunProcedures();
  const toastMissing = useMissingFilesToast();
  async function procedure(run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (error) {
      const missing = missingModelFiles(error);
      if (isEngineMissingRefusal(error)) {
        toastEngineMissing();
      } else if (missing === null) {
        showToast(procedureRefusalToast(error));
      } else {
        await toastMissing(missing);
      }
    }
  }
  return {
    postProcess: (id: FrameId, kind: PostProcessKind, size?: UpscaleSize): Promise<void> =>
      procedure(() => runProcedure(id, kind, size)),
    postProcessMany: (
      ids: readonly FrameId[],
      kind: PostProcessKind,
      size?: UpscaleSize,
    ): Promise<void> => procedure(() => runProcedures(ids, kind, size)),
  };
}

/**
 * The actions on frames that the studio API does alone: the votes (`useVote`), the star of «Обране» (`useFavorite`), trash with undo, «Дублювати» (`useDuplicateFrames`; its undo trashes the copies), restore (at once, `useRestoreFrames`; the gallery asks for the
 * project first, `usePlaceDialog`), reveal in the
 * folder, copy the picture, a prompt or a seed, save (a generated frame as PNG, an own picture in its own format), 2048, cut out, whiten and the contact sheet (shown in its viewer). A failure is a short toast; a success
 * shows itself (the thumb fills, a tile appears), except trash and a vote that takes the frame off the view (`hidesVote`), whose toast carries «Скасувати» — one
 * feedback per event. Call it in `setup`.
 */
export function useApiActions(
  voteOf: (id: FrameId) => Vote | undefined,
  hidesVote: ((vote: Vote | null) => boolean) | undefined,
  favoriteOf: (id: FrameId) => boolean,
) {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const anonymous = useScopeAnonymous();

  const { like, dislike } = useVote(voteOf, hidesVote);
  const favorite = useFavorite(favoriteOf);
  const sheet = useSheet();
  const procedures = useProcedureActions();
  const { restore, bringBack } = useRestoreFrames();

  const trash = useTrashFrames(bringBack);
  const duplicateFrames = useDuplicateFrames(bringBack);

  /** Copies the frame's prompt or seed (read from `frames.get`, cached). */
  function copyField(id: FrameId, field: 'prompt' | 'seed'): Promise<void> {
    return guarded(w().web.features.frameActions.copyFailed, async () => {
      const frame = await queryClient.query(orpc.frames.get.queryOptions({ input: { id } }));
      if (!isGeneratedFrame(frame)) {
        // an imported picture has no prompt or seed (its menu rows are hidden; this guards the types)
        throw new Error('an imported frame has no prompt or seed');
      }
      const copied = await copyText(field === 'prompt' ? frame.prompt : String(frame.seed));
      const done =
        field === 'prompt' ? w().common.promptCopied : w().web.features.frameActions.seedCopied;
      showToast({ text: copied ? done : w().web.features.frameActions.copyFailed });
    });
  }

  /** Downloads each frame under its own name: a generated one as a PNG with the studio's metadata, an own picture in the format it is stored in. */
  function save(ids: readonly FrameId[]): Promise<void> {
    return guarded(w().web.features.frameActions.saveFailed, async () => {
      for (const id of ids) {
        const frame = await queryClient.query(orpc.frames.get.queryOptions({ input: { id } }));
        downloadLink(frameFileUrl(id, { format: savedFormat(frame), download: true }));
      }
    });
  }

  /**
   * Shows the frame's file in Explorer: through the shell's bridge when there is one, else through the server. The anonymous
   * session refuses it: Explorer would keep thumbnails of a frame that is meant to leave no trace.
   */
  function reveal(id: FrameId): Promise<void> {
    if (anonymous.value) {
      return Promise.resolve();
    }
    return guarded(w().web.features.frameActions.revealFailed, async () => {
      const bridge = shellBridge();
      if (bridge === undefined) {
        await client.frames.reveal({ id });
      } else if (!(await bridge.reveal(id)).ok) {
        throw new Error('the shell could not show the frame');
      }
    });
  }

  return {
    like,
    dislike,
    favorite,
    trash,
    restore,
    duplicateFrames,
    copyField,
    save,
    sheet,
    reveal,
    ...procedures,
  };
}
