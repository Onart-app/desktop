<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import {
  cancelJobWord,
  useActiveJobs,
  useCardVersions,
  useFrameStore,
  VERSION_WORDS,
  workOf,
} from '../../../entities/frame/index.ts';
import {
  compareLabel,
  frameActionWords,
  HOLD_WORDS,
  useDetachVersion,
  useDuplicateFrames,
  useRemoveVersion,
  usePurgeConfirm,
  usePurgeFrames,
  useFrameHolds,
  useRestoreFrames,
  useShiftForGood,
} from '../../../features/frame-actions/index.ts';
import { useScopeAnonymous } from '../../../entities/project/index.ts';
import { useQueueActions } from '../../../features/queue-actions/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import {
  comparesVersion,
  frameFileUrl,
  shortcutKeys,
  TOUCH_QUERY,
  useLivePicture,
  useMediaQuery,
  useShiftHeld,
} from '../../../shared/lib/index.ts';
import { CConfirm, CMenu, CRefCircles } from '../../../shared/ui/index.ts';
import { historyView } from '../preview-history.ts';

import type { FrameHold } from '../../../features/frame-actions/index.ts';
import type { HistoryThumb } from '../preview-history.ts';
import type { MenuEntry, MenuPick, RefCircleItem } from '../../../shared/ui/index.ts';
import type { CardId, Frame, FrameId, JobId } from '@onart/contracts';

/** «Видалити назавжди», the frame menu's own words for it. */
const purgeWord = (): string => frameActionWords('purge').label;

/** The touch menu's one row: the long press on a version offers to delete it, as the badge does with a pointer. */
const removeEntry = () =>
  ({
    value: 'remove',
    label: VERSION_WORDS.remove,
    icon: 'trash',
    danger: true,
  }) as const;
const removeRows = (): MenuEntry[] => [removeEntry()];
/** The same row where the PC may delete for good: Shift makes it «Видалити назавжди», after the question. */
const removeOrPurgeRows = (): MenuEntry[] => [
  {
    ...removeEntry(),
    shifted: {
      label: purgeWord(),
      kbd: shortcutKeys('frame.purge'),
      icon: 'delete-forever',
      danger: true,
    },
  },
];
/** The touch menu's row on a version that is not on screen: the comparison with the one that is (the frame menu's «Порівняти»). */
const compareRowOf = (): MenuEntry[] => [
  { value: 'compare', label: compareLabel(), icon: 'preview' },
];
/**
 * The rows that make a version a picture apart: «Відокремити» (only where the card keeps another live version) and «Дублювати» (not in
 * the anonymous session, whose pictures are sealed). A version a job reads, or any while the gallery moves, keeps its rows disabled with
 * the reason in the tooltip and the sheet's second line.
 */
const makeRows = (
  thumb: HistoryThumb,
  hold: FrameHold | null,
  duplicates: boolean,
): MenuEntry[] => {
  const reason = hold === null ? undefined : HOLD_WORDS[hold];
  const held = reason === undefined ? {} : { disabled: true, hint: reason, words: reason };
  const duplicate = frameActionWords('duplicate');
  return [
    ...(thumb.removable
      ? [
          {
            value: 'detach',
            label: VERSION_WORDS.detach,
            icon: 'detach',
            words: VERSION_WORDS.detachHint,
            ...held,
          } as const,
        ]
      : []),
    ...(duplicates
      ? [{ value: 'duplicate', label: duplicate.label, icon: duplicate.icon, ...held } as const]
      : []),
  ];
};
/** The work cell's one row: the job making the next version is cancelled. */
const cancelRows = (): MenuEntry[] => [
  { value: 'cancel', label: cancelJobWord(), icon: 'close', danger: true },
];
/** The keys that step the main along the history, on the tooltip of a version that is not the main. */
const STEP_KEYS = shortcutKeys('preview.version-step');
/** The work cell's key among the circles. */
const WORK = 'work';
/** The key prefix of a seed of the card's own request that has not landed (then its job's id). */
const CELL = 'cell:';

/**
 * `<c-preview-history :frame @open />` — the card's history as the viewer's floating bar holds it: the live versions as 60 px
 * squares of the smallest radius (`c-ref-circles` with `square`), oldest left, one gap, no overlap and no label; when the bar's width runs out
 * the row scrolls sideways and keeps the current version in sight. The main wears the near-white ring; the open version, when it is not the
 * main, a quieter one. A press on another version makes it main at once (`useCardVersions`: the viewer
 * follows the main, so the picture, the prompt and the parameters come with it); a press on the main shows it; Ctrl+click (Cmd) on a version
 * that is not on screen asks for the comparison of the version on screen with it (`open` with `against`; the version in work has none, its tooltip
 * says so), and on touch the version's long-press menu offers the same as «Порівняти». A deleted version leaves no
 * stub: the red remove badge on the square under the pointer (a long press or a right click opens the one-row menu; none on touch) puts it
 * in the trash and offers «Скасувати» (`useRemoveVersion`); with Shift it asks and then deletes for good. The last live version has no
 * badge. While a version of the card is being made its work ends the row: the live preview (it breathes until it comes), a
 * 4 px arc of the steps done where the ring is, «12 / 25» in the tooltip, and the badge cancels the job. Drawn only when the card has two live
 * versions or work in progress (`historyView`); the viewer's trash has no row. `open` asks to show a frame (the route replaces to it).
 */
const props = defineProps<{
  /** The frame the viewer shows; absent on a card whose first frame has not landed (`card` names it). */
  frame?: Frame | undefined;
  /** The card the history is of while `frame` is absent. */
  card?: CardId | undefined;
  /** The job of the version in the making the stage shows: its cell wears the open ring and no landed version does. */
  watching?: JobId | null | undefined;
}>();
const emit = defineEmits<{
  /** Shows `id`; with `against` the viewer compares it (the version on screen) with that version. */
  open: [id: FrameId, against?: FrameId];
  /** Shows the version in the making that `job` draws, live. */
  watch: [job: JobId];
}>();

const versions = useCardVersions(() => props.frame);
const jobs = useActiveJobs();
const store = useFrameStore();
const remove = useRemoveVersion();
const detach = useDetachVersion();
const duplicate = useDuplicateFrames(useRestoreFrames().bringBack);
const anonymous = useScopeAnonymous();
// a version a job reads, or any while the gallery moves, has no remove badge: the studio would refuse it
const holds = useFrameHolds();
const queue = useQueueActions();
const shift = useShiftHeld();
const touch = useMediaQuery(TOUCH_QUERY);
// Shift on a version's badge or menu row deletes it for good after one question (the PC alone; the session has no trash)
const confirmPurge = usePurgeConfirm(usePurgeFrames());
const { open: purgeOpen, title: purgeTitle } = confirmPurge;
const mayPurge = useShiftForGood();
const removeLabel = computed(() =>
  mayPurge.value && shift.value ? purgeWord() : VERSION_WORDS.remove,
);
let purging: HistoryThumb | undefined;

/** The jobs of this card that wait or run: an edit's version in the making, and the seeds of the card's own request. */
const cardJobs = computed(() => {
  const cardId = versions.cardId.value ?? props.card;
  return cardId === undefined ? [] : (jobs.data.value ?? []).filter((job) => job.cardId === cardId);
});
const batch = computed(() => cardJobs.value.filter((job) => job.batch === true));

/** The edit's work on this card: its jobs as one stack (the gallery's tile draws the same). */
const work = computed(() => {
  const cardId = versions.cardId.value;
  const mine = cardJobs.value.filter((job) => job.batch !== true);
  return cardId === undefined || mine.length === 0
    ? undefined
    : workOf(
        cardId,
        mine,
        () => undefined,
        () => 0,
      );
});

const { orpc } = useStudioApi();
const models = useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));

const status = useQuery(orpc.system.status.queryOptions());
const view = computed(() =>
  historyView(versions.items.value, {
    openId: props.frame?.id ?? null,
    watching: props.watching ?? null,
    work: work.value,
    batch: batch.value,
    turn: status.data.value?.queue.turns?.find((turn) => turn.turnId === batch.value[0]?.turnId),
    discarded: store.discarding,
    models: models.data.value,
  }),
);

const preview = useLivePicture(() => view.value?.work?.previewUrl ?? null);
const drawn = computed(() => view.value?.cells.find((cell) => cell.kind === 'drawing'));
const drawnPicture = useLivePicture(() => drawn.value?.previewUrl ?? null);

/** The circles: the versions oldest first, then the work in progress. */
const items = computed<RefCircleItem[]>(() => {
  const shown = view.value;
  if (shown === null) {
    return [];
  }
  const circles = shown.thumbs.map((thumb): RefCircleItem => ({
    key: thumb.id,
    src: frameFileUrl(thumb.id, { w: 256 }),
    hint: thumb.hint,
    mark: thumb.main ? 'main' : thumb.open ? 'open' : undefined,
    kbd: thumb.main ? undefined : STEP_KEYS,
    removable: thumb.removable && holds([thumb.id]) === null,
    removeLabel: removeLabel.value,
  }));
  const making = shown.work;
  const request = shown.cells.map((cell): RefCircleItem =>
    cell.kind === 'drawing'
      ? {
          key: `${CELL}${cell.jobId}`,
          src: drawnPicture.value ?? undefined,
          hint: cell.hint,
          mark: cell.open ? 'open' : undefined,
          fill: cell.progress ?? 0,
          pulse: drawnPicture.value === null,
          removable: true,
          removeLabel: cancelJobWord(),
        }
      : {
          key: `${CELL}${cell.jobId}`,
          hint: cell.hint,
          plain: true,
          queued: cell.place,
          removable: false,
        },
  );
  return [
    ...circles,
    ...(making === null
      ? []
      : [
          {
            key: WORK,
            src: preview.value ?? undefined,
            hint: making.hint,
            mark: making.open ? 'open' : undefined,
            progress: making.progress,
            pulse: preview.value === null,
            removable: true,
            removeLabel: cancelJobWord(),
          } satisfies RefCircleItem,
        ]),
    ...request,
  ];
});

const thumbOf = (key: string): HistoryThumb | undefined =>
  view.value?.thumbs.find((thumb) => thumb.id === key);

/** The version on screen against `thumb`: the viewer opens the comparison (never of a version with itself). */
function compare(thumb: HistoryThumb): void {
  if (props.frame !== undefined && thumb.id !== props.frame.id) {
    emit('open', props.frame.id, thumb.id);
  }
}

/** A press: Ctrl (Cmd) compares the version with the one on screen; else the main is shown, and another live version becomes the main (the viewer follows it). */
function pick(key: string, press: MouseEvent): void {
  const thumb = thumbOf(key);
  if (thumb === undefined) {
    const job =
      key === WORK
        ? view.value?.work?.jobId
        : view.value?.cells.find((cell) => `${CELL}${cell.jobId}` === key)?.jobId;
    if (job !== undefined && !comparesVersion(press)) {
      emit('watch', job);
    }
    return;
  }
  if (comparesVersion(press)) {
    compare(thumb);
  } else if (thumb.main) {
    emit('open', thumb.id);
  } else {
    void versions.makeMain(thumb.id);
  }
}

/** The version the viewer shows leaves it for the card's main, as it goes. */
function leaveVersion(thumb: HistoryThumb): void {
  const main = versions.main.value;
  if (thumb.id === props.frame?.id && !thumb.main && main !== undefined) {
    emit('open', main.id);
  }
}

/** The badge: the version goes to the trash; with Shift (`forGood`, where the PC may) the question comes first and then it is deleted for good. */
function removeVersion(thumb: HistoryThumb, forGood = false): void {
  if (forGood && mayPurge.value) {
    purging = thumb;
    confirmPurge.ask([thumb.id], 0, { active: true, versionOnly: true });
    return;
  }
  void remove({ id: thumb.id, main: thumb.main });
  leaveVersion(thumb);
}

/** The question was answered yes: the viewer steps off the version at once, the call deletes it. */
function deleteForGood(): void {
  if (purging !== undefined) {
    leaveVersion(purging);
  }
  void confirmPurge.confirm();
}

/** The work cell's badge: the job making the next version is cancelled; so is the drawing seed of the card's own request (`key` names it). */
function cancelWork(key: string = WORK): void {
  const jobId =
    key === WORK
      ? view.value?.work?.jobId
      : view.value?.cells.find((cell) => `${CELL}${cell.jobId}` === key)?.jobId;
  if (jobId !== undefined) {
    void queue.cancelJob(jobId);
  }
}

/** A circle's badge (or Delete on it). */
function onRemove(key: string): void {
  const thumb = thumbOf(key);
  if (key === WORK || key.startsWith(CELL)) {
    cancelWork(key);
  } else if (thumb !== undefined) {
    removeVersion(thumb, shift.value);
  }
}

// the touch menu: a long press (or a right click) on a version that can go, or on the work cell
const menuOpen = ref(false);
const menuPoint = ref({ x: 0, y: 0 });
const menuByTouch = ref(false);
const menuRows = ref<MenuEntry[]>(removeRows());
let menuFor: string | undefined;

/**
 * The rows of a version's menu, a divider between groups: «Порівняти» on a finger (the PC has Ctrl+click) for a version that is not on
 * screen, «Відокремити» and «Дублювати», and the removal where it can go.
 */
function rowsOf(thumb: HistoryThumb): MenuEntry[] {
  const hold = holds([thumb.id]);
  const compareRow = touch.value && thumb.id !== props.frame?.id ? compareRowOf() : [];
  const removable = thumb.removable && hold === null;
  const removal = removable ? (mayPurge.value ? removeOrPurgeRows() : removeRows()) : [];
  const groups = [compareRow, makeRows(thumb, hold, !anonymous.value), removal].filter(
    (group) => group.length > 0,
  );
  return groups.flatMap((group, at): MenuEntry[] => (at === 0 ? group : ['sep', ...group]));
}

function askMenu(key: string, point: { x: number; y: number }): void {
  const thumb = thumbOf(key);
  const cancels =
    key === WORK ||
    (key.startsWith(CELL) &&
      items.value.some((item) => item.key === key && item.removable === true));
  const rows = cancels ? cancelRows() : thumb === undefined ? [] : rowsOf(thumb);
  if (rows.length === 0) {
    return;
  }
  menuRows.value = rows;
  menuFor = key;
  menuPoint.value = point;
  menuByTouch.value = touch.value;
  menuOpen.value = true;
}

function onMenuAction(value: string, picked: MenuPick): void {
  if (menuFor === undefined) {
    return;
  }
  if (value === 'cancel') {
    cancelWork(menuFor);
    return;
  }
  const thumb = thumbOf(menuFor);
  if (thumb === undefined) {
    return;
  }
  if (value === 'compare') {
    compare(thumb);
  } else if (value === 'detach') {
    void detach(thumb.id);
  } else if (value === 'duplicate') {
    void duplicate([thumb.id]);
  } else if (value === 'remove') {
    removeVersion(thumb, picked.shift);
  }
}
</script>

<template>
  <template v-if="view">
    <c-ref-circles
      :items="items"
      square
      :aria-label="VERSION_WORDS.history"
      data-testid="preview-history"
      @pick="pick"
      @remove="onRemove"
      @menu="askMenu"
    />
    <c-menu
      v-model:open="menuOpen"
      mode="action"
      :anchor="menuPoint"
      :by-touch="menuByTouch"
      :entries="menuRows"
      @action="onMenuAction"
    />
    <c-confirm
      v-model:open="purgeOpen"
      :title="purgeTitle"
      :confirm-label="purgeWord()"
      @confirm="deleteForGood"
    />
  </template>
</template>
