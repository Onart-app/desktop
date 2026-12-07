import { w } from '../../shared/i18n/index.ts';
import { computed } from 'vue';

import { noEngine, readinessText } from '../../entities/environment/index.ts';
import { useGalleryMoving } from '../../entities/gallery-move/index.ts';
import {
  useProjectNameTaken,
  useProjectScope,
  useRenameProject,
  useScopeAnonymous,
} from '../../entities/project/index.ts';
import { useReadinessHere } from '../../features/compose/index.ts';
import { formatGb, isLoopbackHost, projectName, shortcutKeys } from '../../shared/lib/index.ts';
import { toolbarTitle } from './c-gallery-toolbar/toolbar-title.ts';
import { useGalleryView } from './view-store.ts';

import type { useTrashedFrames } from '../../entities/project/index.ts';
import type { useCollectionView } from '../../features/frame-actions/index.ts';
import type { useGalleryData } from './gallery-data.ts';
import type { Ref } from 'vue';

/** What `useGallerySays` needs from the gallery. */
export interface GallerySaysDeps {
  data: ReturnType<typeof useGalleryData>;
  collect: ReturnType<typeof useCollectionView>;
  /** The trash as the «Кошик» row counts it. */
  trashed: ReturnType<typeof useTrashedFrames>;
  /** A single project's view: not «Обране», the trash or a collection. */
  projectView: Readonly<Ref<boolean>>;
  /** The window is a phone's, where keys mean nothing. */
  phone: Readonly<Ref<boolean>>;
}

/** The icon and the words of each empty view. */
const emptyLooks = () => {
  const t = w().web.widgets.cGallery.empty;
  return {
    trash: { icon: 'trash', text: t.trash },
    collection: { icon: 'collection', text: t.collection },
    favorites: { icon: 'favorite', text: t.favorites },
    found: { icon: 'search', text: t.found },
    disliked: { icon: 'thumb-down', text: t.disliked },
    liked: { icon: 'thumb-up', text: t.liked },
    agent: { icon: 'terminal', text: t.agent },
    project: { icon: 'gallery', text: t.project },
  } as const;
};

/** The toolbar's title, the count beside it and, in a project view, the project's rename field. */
function useToolbarWords({ data, collect, trashed, projectView }: GallerySaysDeps) {
  const scope = useProjectScope();
  const anonymous = useScopeAnonymous();
  const renameProject = useRenameProject();
  const takenBy = useProjectNameTaken();
  // the session's line reads like a project's: the head as wide as the projects panel, then a title and the count; a seed's
  // title is its word, which the rename field opens with: committed unchanged it is no edit (the field saves only a changed name)
  const title = computed(() =>
    toolbarTitle({
      anonymous: anonymous.value,
      trash: data.trash.value,
      favorites: scope.favorites.value,
      inCollection: collect.id.value !== null,
      collectionName: collect.current.value?.name,
      projectName: scope.project.value === null ? undefined : projectName(scope.project.value),
    }),
  );
  const count = computed(() => {
    // in the trash: the row's own count, not the pages loaded so far
    const counted = data.trash.value ? trashed.value : null;
    const n = counted === null ? data.frameCount.value : counted.ids.length;
    // a project says «0» beside its name; the other views say nothing while they are empty
    if (n === 0 && !projectView.value) {
      return '';
    }
    const more = counted === null ? data.hasNext.value : counted.more;
    // the bare number: the toolbar shows it only where the panel's row does not (the folded panel)
    return `${String(n)}${more ? '+' : ''}`;
  });
  // in a project view the toolbar's title is the project's rename field; elsewhere it is plain text
  const rename = computed(() => {
    const project = scope.project.value;
    return projectView.value && project !== null && !anonymous.value
      ? (name: string) => renameProject(project, name)
      : undefined;
  });
  // the names another project holds, for the rename field to say as it is typed
  const taken = computed(() => {
    const project = scope.project.value;
    return project === null ? undefined : takenBy(project);
  });
  return { title, count, rename, taken };
}

/** What an empty view shows: its icon and words. */
function useEmptyWords({ data, collect }: GallerySaysDeps) {
  const view = useGalleryView();
  const scope = useProjectScope();
  const anonymous = useScopeAnonymous();
  /** Under «Агент» only the agent's frames show, so a frame made now would not appear there. The session has no such filter. */
  const agentOnly = computed(
    () => view.author === 'agent' && !anonymous.value && !data.voteOnly.value,
  );
  const look = computed(() => {
    // a search that matches nothing: the view is not empty, the text found none
    if (view.search.trim() !== '') {
      return emptyLooks().found;
    }
    if (data.trash.value) {
      return emptyLooks().trash;
    }
    if (collect.id.value !== null) {
      return emptyLooks().collection;
    }
    if (scope.favorites.value) {
      return emptyLooks().favorites;
    }
    // a thumb for the voted views
    if (data.voteOnly.value) {
      return view.filter === 'dislike' ? emptyLooks().disliked : emptyLooks().liked;
    }
    return agentOnly.value ? emptyLooks().agent : emptyLooks().project;
  });
  return { agentOnly, look };
}

/**
 * The one button an empty project offers while something stops its first frame: the engine's download, the model's install (with
 * the generate that follows) or the catalog where a model is chosen. With nothing stopping it, the project offers none of its own (the gallery adds the white «Додати зображення» under the hint).
 */
export type EmptyStep =
  { kind: 'engine' } | { kind: 'install'; label: string } | { kind: 'models' };

/**
 * The next step an empty view names: what makes the first frame in a project, «Додати в обране», «До добірки…», or what stops a frame
 * from being made; on the PC the button that removes it (`EmptyStep`).
 */
function useEmptyNext(deps: GallerySaysDeps, agentOnly: Readonly<Ref<boolean>>) {
  const { data, collect, projectView, phone } = deps;
  const scope = useProjectScope();
  const { readiness, model } = useReadinessHere();
  // the empty project: its icon and words; a view whose frames a press of «Згенерувати» would not add («Вподобані», «Дизлайкнуті», «Агент»)
  // has no hint
  const view = useGalleryView();
  const searching = computed(() => view.search.trim() !== '');
  const generateView = computed(
    () => projectView.value && !data.voteOnly.value && !agentOnly.value && !searching.value,
  );
  // what stops a frame from being made (the engine, the model's files) is the next step's word
  const stopped = computed(() => readinessText(readiness.value));
  // what stops the first frame has one button on the PC (the device decides, not the width)
  const step = computed<EmptyStep | null>(() => {
    if (!generateView.value || !isLoopbackHost(window.location.hostname)) {
      return null;
    }
    const state = readiness.value;
    if (noEngine(state)) {
      return { kind: 'engine' };
    }
    if (state.kind === 'files-missing' && !state.local) {
      return {
        kind: 'install',
        label: w().common.installAndGenerate(model.value?.name ?? '', formatGb(state.bytes)),
      };
    }
    if (state.kind === 'no-model') {
      return { kind: 'models' };
    }
    return null;
  });
  // the key of the step: only «Обране» has one («Додати в обране» [F]); an empty project has none (the add button keeps Ctrl+V in its tooltip)
  const keys = computed(() =>
    !phone.value && scope.favorites.value && !searching.value
      ? shortcutKeys('frame.favorite') || undefined
      : undefined,
  );
  // the next step: in a project what makes its first frame, in «Обране» the way to fill it («Додати в обране» [F])
  const hint = computed(() => {
    if (searching.value) {
      return undefined;
    }
    if (collect.id.value !== null) {
      return w().web.features.frameActions.rows.collect;
    }
    if (scope.favorites.value) {
      return w().web.features.frameActions.rows.favoriteOn;
    }
    return undefined;
  });
  // what stops the first frame is said by the step's tooltip, not by a line over its button
  const stepHint = computed(() => (step.value === null ? undefined : (stopped.value ?? undefined)));
  return { keys, hint, step, stepHint };
}

/**
 * What the gallery says besides its tiles: the toolbar's title, count and rename field (with the names it may not take), and the empty views — their icon, words and
 * next step. Pure views of the data and the context; the template only draws them. Call it in `setup`.
 */
export function useGallerySays(deps: GallerySaysDeps) {
  const empty = useEmptyWords(deps);
  const next = useEmptyNext(deps, empty.agentOnly);

  // files dropped on the gallery join the open project; «Обране» and «Кошик» are no project, and while the gallery moves it takes none
  const moving = useGalleryMoving();
  const dropKinds = computed<readonly 'file'[]>(() =>
    deps.projectView.value && !moving.value ? ['file'] : [],
  );

  return {
    ...useToolbarWords(deps),
    emptyIcon: computed(() => empty.look.value.icon),
    emptyText: computed(() => empty.look.value.text),
    emptyKeys: next.keys,
    emptyHint: next.hint,
    /** The button the empty project offers on the PC, by what stops its first frame; null when none does. */
    emptyStep: next.step,
    /** What stops the first frame, for the step's tooltip. */
    emptyStepHint: next.stepHint,
    dropKinds,
  };
}
