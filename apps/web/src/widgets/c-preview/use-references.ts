import { skipToken, useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import {
  frameFileName,
  isMaskedFrame,
  madeMaskUrl,
  useCardVersions,
  useFrameRecords,
} from '../../entities/frame/index.ts';
import { requestOfTurn } from '../../features/compose/index.ts';
import { isNotFound, useStudioApi } from '../../shared/api/index.ts';
import { namedReferencesViews, referencesView } from './frame-info.ts';

import type { NamedReferences, ReferencesView } from './frame-info.ts';
import type { Frame, GeneratedFrame } from '@onart/contracts';
import { AssetIdSchema, isGeneratedFrame } from '@onart/contracts';
import type { ComputedRef, Ref } from 'vue';

/** The stored thread of a generated frame, asked only while there is one (its turns hold the ids the sidecar's hashes stand for). */
function useThreadOf(generated: ComputedRef<GeneratedFrame | undefined>) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.threads.get.queryOptions({
      input: computed(() =>
        generated.value === undefined ? skipToken : { id: generated.value.threadId },
      ),
    }),
  );
}

/** The ids among `records` that are gone: in the trash, purged, or unknown to the studio (its project was deleted). */
const goneIds = (records: ReturnType<typeof useFrameRecords>['value']): string[] =>
  [...records].flatMap(([id, record]) =>
    record.unknown || (record.frame !== undefined && record.frame.status !== 'active') ? [id] : [],
  );

/** The references row with the base's mask: a masked frame (an edit of an area) shows its area as a circle over its base. */
export interface StackedReferences extends ReferencesView {
  /** The painted area the frame was made with; `src` is its picture when this page painted it, else undefined (the mask's glyph). */
  mask: { src: string | undefined } | null;
}

/**
 * The open frame's references row: `referencesView` over what the studio keeps. A frame's own `refs` are hashes, so the
 * ids that tell a gallery frame from an uploaded file come from the request its turn stored (`threads.get`, asked only while the
 * frame has references; the row waits for the answer, so it is built once, with pictures), and the parent is named from its own
 * `frames.get` (the preview prefetches the neighbours with the same key, so a stepped-to parent is often there already). Every referenced frame is read the same way: one in the trash or erased makes a gone circle.
 * A base that is another version of the same card says in its tooltip that a press makes it the main one.
 */
export function useReferences(frame: Ref<Frame>): ComputedRef<StackedReferences | null> {
  const { orpc } = useStudioApi();
  const card = useCardVersions(frame);
  const generated = computed(() => {
    const open = frame.value;
    // a start image counts too: one of another project is an asset the sidecar's hashes cannot name
    return isGeneratedFrame(open) &&
      (open.refs.length > 0 || open.init !== undefined || isMaskedFrame(open))
      ? open
      : undefined;
  });
  const thread = useThreadOf(generated);
  const parent = useQuery(
    orpc.frames.get.queryOptions({
      input: computed(() =>
        frame.value.parentId === null ? skipToken : { id: frame.value.parentId },
      ),
      retry: (count: number, error: unknown) => count < 1 && !isNotFound(error),
    }),
  );
  /** The area's picture, when this page painted the mask the frame was made with (the request names it by its asset). */
  const maskSrc = computed(() => {
    const open = generated.value;
    const turns = thread.data.value?.turns;
    const asset = AssetIdSchema.safeParse(
      open === undefined || turns === undefined ? undefined : requestOfTurn(turns, open)?.mask,
    );
    return asset.success ? madeMaskUrl(asset.data) : undefined;
  });
  /**
   * The base of a frame that names no parent, when the request's start image is an imported picture: a frame of another project (or
   * workspace) follows into the request's project as an asset, so the stored request names that asset and the frame has no parent to draw.
   */
  const baseAsset = computed(() => {
    const open = generated.value;
    const turns = thread.data.value?.turns;
    if (open === undefined || turns === undefined || open.parentId !== null) {
      return undefined;
    }
    const asset = AssetIdSchema.safeParse(requestOfTurn(turns, open)?.init);
    return asset.success ? asset.data : undefined;
  });
  /** The request's reference ids, once known (null while the row waits for the thread). */
  const refs = computed<string[] | null>(() => {
    const open = generated.value;
    // the ids are not known yet: the row is built once, not as hashes that then turn into pictures
    if (open !== undefined && thread.isPending.value) {
      return null;
    }
    const turns = thread.data.value?.turns;
    const ids =
      open === undefined || turns === undefined ? undefined : requestOfTurn(turns, open)?.refs;
    // the request may hold more than the model took: the sidecar's count is what the frame used
    return open === undefined ? [] : (ids?.slice(0, open.refs.length) ?? open.refs);
  });
  // each referenced frame's own record (the parent's is the query above): one that is in the trash or purged, or that the studio no
  // longer knows (its project was deleted), is a gone circle
  const records = useFrameRecords(computed(() => refs.value ?? []));
  const gone = computed(() => goneIds(records.value));
  return computed(() => {
    if (refs.value === null) {
      return null;
    }
    const name = parent.data.value === undefined ? undefined : frameFileName(parent.data.value);
    const out = new Set<string>(gone.value);
    const parentId = frame.value.parentId;
    const parentLost =
      isNotFound(parent.error.value) ||
      (parent.data.value !== undefined && parent.data.value.status !== 'active');
    if (parentId !== null && parentLost) {
      out.add(parentId);
    }
    // a base that is another version of this card: a press on it makes it the main one
    const base = card.items.value.find((item) => item.id === parentId);
    const baseMakesMain = base?.status === 'active' && base.main === false;
    const view = referencesView(refs.value, frame.value.parentId, name, {
      gone: out,
      baseMakesMain,
      baseAsset: baseAsset.value,
    });
    return view === null
      ? null
      : {
          ...view,
          // the area is drawn over the base, whether the base is a frame or an imported picture
          mask:
            isMaskedFrame(frame.value) && view.circles.some((circle) => circle.parent)
              ? { src: maskSrc.value }
              : null,
        };
  });
}

/**
 * The open frame's rows of named pictures (`namedReferencesViews`): the ids come from the request its turn stored (the sidecar keeps only
 * hashes), cut to the count the frame used, as the references'. A picture in the trash or erased is a gone circle. Empty while the thread is
 * on its way, and for a frame that used no named input.
 */
export function useNamedReferences(frame: Ref<Frame>): ComputedRef<NamedReferences[]> {
  const generated = computed(() => {
    const open = frame.value;
    return isGeneratedFrame(open) && Object.keys(open.images ?? {}).length > 0 ? open : undefined;
  });
  const thread = useThreadOf(generated);
  const images = computed<Record<string, string[]>>(() => {
    const open = generated.value;
    const turns = thread.data.value?.turns;
    const asked =
      open === undefined || turns === undefined ? undefined : requestOfTurn(turns, open)?.images;
    return Object.fromEntries(
      Object.entries(open?.images ?? {}).map(([name, hashes]) => [
        name,
        asked?.[name]?.slice(0, hashes.length) ?? [],
      ]),
    );
  });
  const records = useFrameRecords(computed(() => Object.values(images.value).flat()));
  const gone = computed(() => new Set(goneIds(records.value)));
  return computed(() => namedReferencesViews(images.value, gone.value));
}
