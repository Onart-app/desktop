import { w } from '../../shared/i18n/index.ts';
import { skipToken, useQuery } from '@tanstack/vue-query';
import { isGeneratedFrame } from '@onart/contracts';
import { computed, inject, provide, ref } from 'vue';

import { helperPausedWord, useHoveredFrame, useHoveredRows } from '../../entities/frame/index.ts';
import { useLoadNeeded } from '../../entities/memory/index.ts';
import { projectLine, useFromElsewhere, useProjects } from '../../entities/project/index.ts';
import { requestOfTurn, useHelperPhase } from '../../features/compose/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';

import type {
  Frame,
  FrameId,
  ModelInfo,
  ProjectId,
  StoredGenerationRequest,
} from '@onart/contracts';
import type { InjectionKey, Ref } from 'vue';

/** The request the hovered frame was made from; `request` is undefined for a frame whose turn is no generation or is gone. */
export interface HoveredRequest {
  id: FrameId;
  request: StoredGenerationRequest | undefined;
}

/** What the gallery's tiles read beyond their entry: the model list (tags, names), the frame under the pointer (the hint) and the way out of a wait for a model. */
export interface TileFacts {
  /** `models.list`; empty while it has not answered. */
  models: Readonly<Ref<readonly ModelInfo[]>>;
  /** The hovered frame, whole (`useHoveredFrame`). */
  hovered: Readonly<Ref<Frame | undefined>>;
  /** The request of the hovered frame (its thread's turn, asked only for the tile under the pointer); undefined while the answer is on its way. */
  hoveredRequest: Readonly<Ref<HoveredRequest | undefined>>;
  /** The rows of the hovered frame's card (`frames.versions`, asked for that card alone and cached): the card's steps read them; undefined while the answer is on its way. */
  hoveredRows: Readonly<Ref<readonly Frame[] | undefined>>;
  /** The hint's line that names a frame's project, in «Обране» and a collection's view; undefined everywhere else, and while the projects are not known. */
  projectLine: (id: ProjectId) => string | undefined;
  /** Some part a waiting frame needs is out of memory and can be put in (`neededKeysOf`): a tile that waits for a model offers it. */
  canLoadNeeded: Readonly<Ref<boolean>>;
  /** Why that way out cannot work now (the memory is too short for every part); null while it can. */
  loadNeededOff: Readonly<Ref<string | null>>;
  /** Puts the parts the waiting frames need into memory (the queue's «Потрібне в памʼять»); nothing while the backend is lost. */
  loadNeeded: () => void;
  /** The words of the mark on the frame a vision model reads: «Читаю зображення», «Асистент чекає: пауза» while the paused queue holds the call. */
  readingWord: Readonly<Ref<string>>;
}

const TILE_FACTS: InjectionKey<TileFacts> = Symbol('tile-facts');

const NONE: TileFacts = {
  models: ref([]),
  hovered: ref(undefined),
  hoveredRequest: ref(undefined),
  hoveredRows: ref([]),
  projectLine: () => undefined,
  canLoadNeeded: ref(false),
  loadNeededOff: ref(null),
  loadNeeded: () => undefined,
  readingWord: computed(() => w().web.widgets.cGallery.reading),
};

/**
 * The gallery's one provider of {@link TileFacts} for its tiles (a single model query and a single hover query, not one per tile).
 * Call it in `setup`.
 */
export function provideTileFacts(): void {
  const { orpc } = useStudioApi();
  const models = useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));
  const projects = useProjects();
  const elsewhere = useFromElsewhere();
  const list = computed(() => models.data.value ?? []);
  const { canLoadNeeded, loadNeededOff, loadNeeded } = useLoadNeeded();
  const hovered = useHoveredFrame();
  const hoveredRows = useHoveredRows(hovered);
  const phase = useHelperPhase();
  const readingWord = computed(() =>
    phase.value === 'paused'
      ? `${w().common.assistant} ${helperPausedWord()}`
      : w().web.widgets.cGallery.reading,
  );
  const thread = useQuery(
    orpc.threads.get.queryOptions({
      input: computed(() => {
        const frame = hovered.value;
        return frame !== undefined && isGeneratedFrame(frame) ? { id: frame.threadId } : skipToken;
      }),
      staleTime: Infinity,
    }),
  );
  // a failed answer is an answer: the card then falls back to the frame's own size instead of waiting for ever
  const hoveredRequest = computed<HoveredRequest | undefined>(() => {
    const frame = hovered.value;
    if (frame === undefined) {
      return undefined;
    }
    if (!isGeneratedFrame(frame)) {
      return { id: frame.id, request: undefined };
    }
    const turns = thread.data.value?.turns;
    if (turns === undefined) {
      return thread.isError.value ? { id: frame.id, request: undefined } : undefined;
    }
    return { id: frame.id, request: requestOfTurn(turns, frame) };
  });
  provide(TILE_FACTS, {
    models: list,
    hovered,
    hoveredRequest,
    hoveredRows,
    projectLine: (id) => (elsewhere.value ? projectLine(projects.data.value, id) : undefined),
    canLoadNeeded,
    loadNeededOff,
    loadNeeded,
    readingWord,
  });
}

/** The facts the gallery provides; a tile mounted alone gets none (no tag, no hint beyond its size). */
export const useTileFacts = (): TileFacts => inject(TILE_FACTS, NONE);
