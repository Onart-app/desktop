import { onBeforeUnmount, readonly, ref, watch } from 'vue';

import { loadPreviewImage } from './preview-image.ts';

import type { Ref } from 'vue';

/**
 * Who takes the last picture of a job over when the host stops showing it: a finished frame's tile keeps it on screen until its own
 * picture has loaded. `owner` names the job the host draws now; when it changes, or the host goes, the picture on screen is given to `give`
 * under the job it belonged to, and the receiver revokes its object URL.
 */
export interface LivePictureHandover<Owner> {
  owner: () => Owner;
  give: (owner: Owner, picture: string) => void;
}

/** The picture on screen: `show` swaps it (and revokes the old object URL), `giveAway` passes it to the receiver, which then owns the URL. */
function usePictureSlot<Owner>(handover: LivePictureHandover<Owner> | undefined) {
  const shown = ref<string | null>(null);
  function show(next: string | null): void {
    const old = shown.value;
    shown.value = next;
    if (old !== null && old !== next) {
      URL.revokeObjectURL(old);
    }
  }
  function giveAway(owner: Owner | undefined): void {
    const picture = shown.value;
    if (handover !== undefined && owner !== undefined && picture !== null) {
      shown.value = null;
      handover.give(owner, picture);
    }
  }
  return { shown, show, giveAway };
}

/**
 * The live preview of a running job as a picture ready to draw: `url` is the newest preview URL the job offers (null
 * when it has none), the result an object URL of a picture that has already decoded, so swapping is never blank. A load that is under
 * way is not cancelled by a newer URL (on a slow link the pictures would never land): when it ends the picture is shown and the
 * newest URL is fetched next; it is cancelled only when the job offers no preview any more. A picture is replaced only once the next is decoded (no flicker); a fetch that fails keeps the picture on screen, and
 * null is what it shows only while it has had none. A `url` of null drops the picture. The object URLs are revoked when replaced and
 * when the calling component goes, except a picture given away (`handover`). A job that has ended answers the page with an empty `204`, so a
 * newly offered URL is fetched at once. Call it in `setup`; the tile's work layer and the viewer's history row both draw this.
 */
export function useLivePicture<Owner = never>(
  url: () => string | null,
  handover?: LivePictureHandover<Owner>,
): Readonly<Ref<string | null>> {
  const { shown, show, giveAway } = usePictureSlot(handover);
  let wanted: string | null = null; // the newest URL the job offers
  let tried: string | null = null; // the URL whose load ran last
  let syncing = false;
  let gone = false;
  // read through functions: the loop below awaits, and these change meanwhile (a narrowing would not know)
  const stopped = (): boolean => gone;
  const newest = (): string | null => wanted;
  // the load under way: it is aborted when the job offers no preview any more or the host goes (a request for a picture the studio
  // has already dropped would only come back as a 404)
  let loading: AbortController | null = null;

  /** Loads the wanted URL, one load at a time; whatever arrived meanwhile is fetched after, never instead. */
  async function sync(): Promise<void> {
    if (syncing) {
      return;
    }
    syncing = true;
    try {
      for (;;) {
        const next = newest();
        if (stopped() || next === null || next === tried) {
          break;
        }
        tried = next;
        const own = new AbortController();
        loading = own;
        const ready = await loadPreviewImage(next, own.signal);
        if (loading === own) {
          loading = null;
        }
        if (ready === null) {
          continue; // the fetch failed: keep the picture on screen (a newer URL may still be wanted)
        }
        if (stopped() || newest() === null) {
          URL.revokeObjectURL(ready); // the host went, or the job has no preview any more
          tried = null;
          continue;
        }
        show(ready);
      }
    } finally {
      syncing = false;
    }
  }

  watch(
    url,
    (next) => {
      wanted = next;
      if (next === null) {
        tried = null;
        loading?.abort();
        show(null);
        return;
      }
      void sync();
    },
    { immediate: true },
  );

  if (handover !== undefined) {
    // before the new job's own preview URL is read: the picture on screen is still the old job's
    watch(
      handover.owner,
      (_now, before) => {
        giveAway(before);
        loading?.abort();
        tried = null;
      },
      { flush: 'sync' },
    );
  }

  onBeforeUnmount(() => {
    gone = true;
    loading?.abort();
    giveAway(handover?.owner());
    show(null);
  });
  return readonly(shown);
}
