import { firstRefSize } from '@onart/contracts';
import { keepPreviousData, useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import { useProjectScope, useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useComposer } from './composer.ts';
import { useDraftStore } from './draft-store.ts';
import { baseOn, followsRef, refChipLabel, usesMask } from './mode.ts';
import { choiceLongSide } from './profiles.ts';
import { useRefRecords, sizeProject } from './ref-records.ts';
import { requestSize } from './request.ts';
import { currentSize, shapeChosen } from './size.ts';

import type { Composer } from './composer.ts';
import type { Size, SizeContext } from './size.ts';
import type { FrameSize, FrameSizeInput } from '@onart/contracts';

/** The natural size of the picture at `url` (an imported file's object URL), read once it loads; undefined while there is none or it cannot be read. */
function useNaturalSize(url: () => string | undefined) {
  const size = ref<{ width: number; height: number }>();
  watch(
    url,
    (now) => {
      size.value = undefined;
      if (now === undefined) {
        return;
      }
      const image = new Image();
      image.onload = () => {
        if (url() === now && image.naturalWidth > 0 && image.naturalHeight > 0) {
          size.value = { width: image.naturalWidth, height: image.naturalHeight };
        }
      };
      image.src = now;
    },
    { immediate: true },
  );
  return size;
}

/** The sides a model draws and the profile's long side for the panel's choice, or undefined for a model with no `limits` (or before the choice is known). */
function sizeContextOf(composer: Composer): SizeContext | undefined {
  const limits = composer.info.value?.limits;
  const chosen = composer.choice.value;
  return limits === undefined || chosen === undefined
    ? undefined
    : { limits, longSide: chosen.base.longSide };
}

/**
 * The size of an imported file as the first reference in a view with no project, where the studio is not asked: the file's own shape at
 * the draft's «Розмір», or, once a shape is chosen, that shape.
 */
function uploadSizeOf(composer: Composer, natural: Size): FrameSize | undefined {
  const draft = useDraftStore();
  const picked = composer.mode.value;
  const chosen = composer.choice.value;
  if (picked === null || chosen === undefined) {
    return undefined;
  }
  const at = sizeContextOf(composer);
  const size =
    at !== undefined && shapeChosen(draft.sizeState(), draft.ratioPicked)
      ? currentSize(draft.sizeState(), at)
      : firstRefSize(natural, draft.sizeBase ?? choiceLongSide(chosen), picked.mode.inputs.grid);
  return { mode: picked.mode.name, ...size, warnings: [] };
}

/**
 * The size of a frame in an edit, from the studio (`generate.size`). An edit takes its proportion from the first
 * reference, so the ratio tiles say nothing about the frame; what the panel shows has to be what the job renders, and the
 * rule lives in core, not here. `fromRef` says whether the panel is in such a mode (a reference is in use); `current` is the
 * size the request would get now, `refLabel` the
 * chip of the reference the proportion comes from. Until the user chooses a shape (`shapeChosen`) the studio is asked with «Розмір» alone;
 * once he has, with the shape the request carries, so the size shown is the one the job renders. With a painted area on the base the
 * studio is asked with the base as the init image and no shape: the frame is the base's own size. Everything is `undefined` / `false` outside an edit, where the panel
 * computes the size itself (`sizeAtArea`). `composer` is the panel's (the panel itself passes it, before it provides it). The studio is asked with the fields the request sends.
 * Every frame in the draft (the base too) is read with `frames.get`, which the `frame.updated` event keeps current: one that is
 * purged or no longer known leaves the draft in one act, as one removed by hand does, with no toast, and is never asked about
 * again; a trashed frame stays, and so does a live frame of another project. A view with no project (the favourites, a
 * collection, the trash) sizes the edit in the first reference's own project, read from that same record.
 */
export function useFramePreview(composer: Composer = useComposer()) {
  const { client } = useStudioApi();
  const draft = useDraftStore();
  const scope = useProjectScope();
  const anonymous = useScopeAnonymous();
  const fromRef = computed(() => followsRef(composer.mode.value));

  const records = useRefRecords();

  const input = computed<FrameSizeInput | null>(() => {
    const picked = composer.mode.value;
    const model = composer.info.value;
    const chosen = composer.choice.value;
    if (!fromRef.value || picked === null || model === undefined || chosen === undefined) {
      return null;
    }
    const used = draft.refs.slice(0, picked.used);
    const projectId = sizeProject(scope.projectId.value, used, records.value, !anonymous.value);
    if (projectId === null) {
      return null;
    }
    const shaped = shapeChosen(draft.sizeState(), draft.ratioPicked);
    // a mode that grows from the base: it is the init image; a painted area is its own size and no «Розмір» changes that, a start image keeps its proportion
    const [first, ...others] = used;
    const fixed = usesMask(picked) && first !== undefined;
    return {
      model: model.id,
      mode: picked.mode.name,
      profile: chosen.base.name,
      ...(fixed ? {} : requestSize(draft.sizeState(), model, true, shaped)),
      projectId,
      ...(picked.mode.inputs.init && first !== undefined
        ? {
            init: first.id,
            ...(others.length === 0 ? {} : { refs: others.map((entry) => entry.id) }),
          }
        : { refs: used.map((entry) => entry.id) }),
    };
  });

  const query = useQuery({
    queryKey: computed(() => ['generate', 'size', 'panel', input.value]),
    enabled: computed(() => input.value !== null),
    // the answer depends only on its inputs (the refs are immutable, the manifest is fixed): it never goes stale
    staleTime: Infinity,
    // `generate.size` follows a picture of another project into this one as a submit does; a reference that does not follow
    // (purged, or the session's into a normal project) stays unknown to it: no retries, no console storm
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: (): Promise<FrameSize> => {
      if (input.value === null) {
        throw new Error('no size is asked while the panel is not in an edit');
      }
      return client.generate.size(input.value);
    },
  });
  const answer = computed(() => (fromRef.value ? query.data.value : undefined));

  // an imported file as the first reference in a view with no project: the studio is not asked (there is no project to size it in), the file's own shape is
  const upload = computed(() => {
    const first = draft.refs[0];
    return fromRef.value && scope.projectId.value === null && first?.kind === 'asset'
      ? first
      : undefined;
  });
  const natural = useNaturalSize(() => upload.value?.thumb);
  const uploadSize = computed(() =>
    natural.value === undefined ? undefined : uploadSizeOf(composer, natural.value),
  );

  return {
    fromRef,
    /** A painted area on the base fixes the frame at the base's own size: the format row shows it and stands still. */
    fixed: computed(() => usesMask(composer.mode.value)),
    /** The studio refused to size the edit (no retries): nothing more will come, so the panel stops waiting for it. */
    failed: computed(() => fromRef.value && query.isError.value),
    current: computed(() => answer.value ?? uploadSize.value),
    /** The first reference's own pixels (a gallery frame's record, an imported file's natural size) once known: the shape an untouched edit lights a tile for. */
    refShape: computed<Size | undefined>(() => {
      const first = draft.refs[0];
      const frame = first?.kind === 'frame' ? records.value.get(first.id)?.frame : undefined;
      return frame === undefined ? natural.value : { width: frame.width, height: frame.height };
    }),
    refLabel: computed(() => refChipLabel(0, baseOn(composer.info.value, draft.base))),
  };
}
