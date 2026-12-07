import { w } from '../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import {
  projectsOf,
  useProjects,
  useScopeAnonymous,
  useScopeWorkspace,
} from '../../entities/project/index.ts';
import {
  placeVerbs,
  moveRequest,
  placeEntries,
  placeQuestion,
  RESTORE_NEW,
  RESTORE_NO_CHOICE,
  restoreStart,
} from './place-request.ts';
import { usePlaceActs } from './use-place-acts.ts';
import { usePlaceCell } from './use-place-cell.ts';

import type { PlaceActs } from './use-place-acts.ts';
import type { PlaceRequest, RestoreSource } from './place-request.ts';
import type { FrameId } from '@onart/contracts';

/**
 * The one dialog where frames go (acts that work alike look alike): «Відновити» from the trash (a restore always asks where to
 * put the frames back, and the place can be changed), «Перемістити…» between projects and
 * the anonymous session's «Зберегти в колекцію…» all ask the same two things, the workspace (`usePlaceCell`: the one on screen
 * to start with; the cell is not drawn with one workspace) and the project in it. `askRestore` and `askMove`
 * open it; `entries`, `target`, `place`, `choose`, `choosePlace` and `confirm` drive a `c-restore-dialog` (`c-place-dialog` draws it).
 *
 * A restore always asks. The choice defaults to the project the frames came from; frames from several projects default to «На свої
 * місця», the first row, which sends each home (bringing back the source projects that sit in the trash) and is offered unless a
 * source is gone for good; with such a source there is no default (`RESTORE_NO_CHOICE`) and `confirm` waits for a pick. That start is taken on the workspace on
 * screen: in another workspace the list is that workspace's, with no «На свої місця», and
 * its first project is chosen; back on the workspace on screen the start returns. A move defaults to the first project that is not
 * the frames' own, and a project all the frames are in is not offered. Where there is no project to choose, the choice is «Новий
 * проєкт», the last row, which makes one in the chosen workspace. What `confirm` does is `usePlaceActs`. Call it in `setup`.
 */
export function usePlaceDialog(options: PlaceActs) {
  const projects = useProjects();
  const onScreen = useScopeWorkspace();
  const anonymous = useScopeAnonymous();
  const run = usePlaceActs(options);
  const cell = usePlaceCell();

  const open = ref(false);
  const request = ref<PlaceRequest | null>(null);
  const target = ref<string>(RESTORE_NO_CHOICE);
  // a question is answered once; `request` stays, so the dialog's words and rows do not change under its closing animation
  let answered = false;
  /** The choice a restore starts with on the workspace on screen: it returns when the dialog is back there. */
  const startTarget = ref<string>(RESTORE_NO_CHOICE);

  /** The projects of the chosen workspace that are offered: not the one every moved frame is in already. */
  const offered = computed(() =>
    cell.projects.value.filter((project) => project.id !== (request.value?.shared ?? null)),
  );
  const entries = computed(() => placeEntries(offered.value, request.value, cell.elsewhere.value));

  /** The choice for the chosen workspace: a restore's start on the one on screen, else its first project, or «Нова колекція». */
  function defaultTarget(): string {
    return request.value?.kind === 'restore' && !cell.elsewhere.value
      ? startTarget.value
      : (offered.value[0]?.id ?? RESTORE_NEW);
  }

  /** Opens the dialog on `next`. */
  function begin(next: PlaceRequest, start: string): void {
    request.value = next;
    answered = false;
    startTarget.value = start;
    cell.begin();
    target.value = defaultTarget();
    open.value = true;
  }

  /** Asks where `sources` go back to; always asks, even with one project or none. */
  function askRestore(sources: readonly RestoreSource[]): void {
    if (sources.length > 0) {
      const known = projectsOf(projects.data.value, onScreen.value).map((project) => project.id);
      const start = restoreStart(sources, known);
      begin(start.request, start.target);
    }
  }

  /** Asks where `ids` go: «Перемістити», in the anonymous session «Зберегти» (nothing enters the session). */
  function askMove(ids: readonly FrameId[]): void {
    if (ids.length > 0) {
      begin(moveRequest(ids, anonymous.value, options.projectOf), RESTORE_NO_CHOICE);
    }
  }

  /** The workspace cell's choice: that workspace's projects replace the list, and the choice goes to its first (or «Нова колекція»). */
  function choosePlace(value: string | readonly string[] | null): void {
    cell.choose(value);
    target.value = defaultTarget();
  }

  /** Does what was asked in the chosen project; a choice not made yet (a deleted source) waits. */
  async function confirm(): Promise<void> {
    const asked = request.value;
    if (asked !== null && !answered && target.value !== RESTORE_NO_CHOICE) {
      answered = true;
      await run(asked, target.value, cell.chosen.value ?? undefined);
    }
  }

  return {
    open,
    title: computed(() =>
      request.value === null ? '' : placeQuestion(request.value.kind, request.value.ids.length),
    ),
    confirmLabel: computed(() => placeVerbs()[request.value?.kind ?? 'restore']),
    // «Куди» while the projects stand alone, «Проєкт» under the workspace cell
    label: computed(() =>
      cell.entry.value === undefined
        ? w().web.features.frameActions.whereLabel
        : w().web.features.frameActions.collectionLabel,
    ),
    entries,
    target,
    place: cell.entry,
    askRestore,
    askMove,
    /** The projects cell's choice (`update:modelValue`): a project id, `RESTORE_ORIGIN` or `RESTORE_NEW`. */
    choose: (value: string | readonly string[] | null): void => {
      if (typeof value === 'string') {
        target.value = value;
      }
    },
    choosePlace,
    confirm,
    /** The dialog asks to close (Esc, «Скасувати», a press away). */
    setOpen: (value: boolean): void => {
      open.value = value;
    },
  };
}

/** What `usePlaceDialog` hands its owner: the dialog's state and its picks. */
export type PlaceDialog = ReturnType<typeof usePlaceDialog>;
