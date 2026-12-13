import { useQueryClient } from '@tanstack/vue-query';
import { computed, shallowRef, watch } from 'vue';

import {
  cachedCardRows,
  loadCardRows,
  newestLanded,
  newestVersion,
  useActiveJobs,
} from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useLivePicture } from '../../shared/lib/index.ts';
import { watchedView } from './preview-making.ts';

import type { useCardVersions } from '../../entities/frame/index.ts';
import type { Size } from '../../shared/ui/index.ts';
import type { FrameId, FrameVersions, Job, JobId } from '@onart/contracts';
import type { Ref } from 'vue';

/** What the viewer tells the stage's version in the making. */
export interface MakingStageSource {
  /** The open frame, the landed version the stage stands on; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The open frame's card (`useCardVersions`): its rows name the frame a job made. */
  card: ReturnType<typeof useCardVersions>;
  /** The viewer is asked to show `id`. */
  open: (id: FrameId) => void;
}

/** The version in the making the stage shows. */
interface MakingStage {
  /** The job that draws it. */
  jobId: JobId;
  /** Its live picture, ready to draw; null until the engine has offered a preview (the stage holds the frame's box empty). */
  picture: string | null;
  /** The size its frame will have; undefined while the job is not known. */
  size: Size | undefined;
}

/** The job's last live picture and size, which the stage keeps drawing after the job has left the queue until the frame it made is known. */
function useLastView(job: Readonly<Ref<Job | undefined>>, reset: Readonly<Ref<unknown>>) {
  const url = shallowRef<string | null>(null);
  const size = shallowRef<Size | undefined>(undefined);
  watch(
    reset,
    () => {
      url.value = null;
      size.value = undefined;
    },
    { flush: 'sync' },
  );
  watch(
    job,
    (now) => {
      if (now !== undefined) {
        const view = watchedView(now);
        url.value = view.previewUrl ?? url.value;
        size.value = view.size ?? size.value;
      }
    },
    { immediate: true, flush: 'sync' },
  );
  return { picture: useLivePicture(() => url.value), size };
}

/**
 * The stage's version in the making. The stage shows a landed frame (`frameId`) or, over it, the live picture of a version its card is making
 * (a seed of the card's request, or an edit): `watchJob` puts one there, and `openCard` opens a card on its newest version, which is the seed that
 * draws now when there is one. The version in the making belongs to the frame it was put over: the viewer moving to another frame ends it.
 * When its job lands, the frame whose `jobId` is that job (a row of the card's history) takes the stage; when the job ends with no frame
 * (cancelled, failed) the card's newest landed version does. The picture stays as it was while the history is read after a landing. Nothing
 * here calls `frames.setMain`: only the card's own acts move the main.
 */
export function useMakingStage({ frameId, card, open }: MakingStageSource) {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const jobs = useActiveJobs();
  const target = shallowRef<{ job: JobId; anchor: FrameId } | null>(null);
  const on = computed(() => {
    const now = target.value;
    return now !== null && now.anchor === frameId() ? now : null;
  });
  const job = computed(() =>
    on.value === null
      ? undefined
      : (jobs.data.value ?? []).find((item) => item.id === on.value?.job),
  );
  const last = useLastView(job, on);
  const stage = computed<MakingStage | null>(() =>
    on.value === null
      ? null
      : { jobId: on.value.job, picture: last.picture.value, size: last.size.value },
  );

  // the job left the queue: its frame lands (the history names the job that made it) or it ended with none
  watch(
    [on, job, () => card.items.value, () => card.fetching.value, () => jobs.isSuccess.value],
    () => {
      const now = on.value;
      if (now === null || job.value !== undefined || !jobs.isSuccess.value) {
        return;
      }
      const made = card.items.value.find(
        (row) => row.status === 'active' && 'jobId' in row && row.jobId === now.job,
      );
      if (made !== undefined) {
        open(made.id);
      } else if (!card.fetching.value) {
        target.value = null;
        const newest = newestLanded(card.items.value);
        if (newest !== undefined && newest.id !== frameId()) {
          open(newest.id);
        }
      }
    },
    { immediate: true },
  );

  /** Shows the version in the making that `jobId` draws over the landed frame `anchor` (the open frame by default). */
  function watchJob(jobId: JobId, anchor: FrameId | null = frameId()): void {
    target.value = anchor === null ? null : { job: jobId, anchor };
  }

  /** Opens `id`, a card's frame, on the card's newest version as `rows` (the card's history, when known) say. */
  function settle(id: FrameId, rows: FrameVersions | undefined): void {
    const newest =
      rows === undefined
        ? undefined
        : newestVersion(rows.items, rows.cardId, jobs.data.value ?? []);
    const anchor = newest?.landed?.id ?? id;
    if (newest?.making !== undefined) {
      watchJob(newest.making.id, anchor);
    }
    open(anchor);
  }

  let asked = 0;
  /**
   * Opens the card of the frame `id` (a gallery's frame) on its newest version: the seed that draws now, shown live over the card's newest
   * landed frame, else the newest landed frame. A card already read opens at once; otherwise the studio is asked (`wait`), or, for a step
   * along the gallery whose neighbours were fetched ahead, the frame itself opens. When the card cannot be read the frame itself opens.
   */
  function openCard(id: FrameId, wait = true): void {
    asked += 1;
    const mine = asked;
    const known = cachedCardRows(queryClient, orpc, id);
    if (known !== undefined || !wait) {
      settle(id, known);
      return;
    }
    void loadCardRows(queryClient, orpc, id)
      .catch(() => undefined) // the card cannot be read now: the frame the user pressed is what opens
      .then((rows) => {
        if (mine === asked) {
          settle(id, rows);
        }
      });
  }

  return { stage, watchJob, openCard };
}
