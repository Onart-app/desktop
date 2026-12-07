import { initModeOf } from '@onart/contracts';
import { computed, ref } from 'vue';

import {
  hasParams,
  MASK_CIRCLE,
  useFrameRecords,
  whiteFactOf,
} from '../../../entities/frame/index.ts';
import { useScopeAnonymous } from '../../../entities/project/index.ts';
import {
  editsWithBase,
  useAreaActs,
  useDraftStore,
  useIntakeDoors,
} from '../../../features/compose/index.ts';
import {
  canUpscaleFrame,
  catalogKindOf,
  frameMenuEntries,
  isFrameAction,
  useDetailSupport,
  useSelectionActions,
} from '../../../features/frame-actions/index.ts';
import { useOpenHelperCatalog } from '../../../features/settings-nav/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { canCopyImage, isPhone } from '../../../shared/lib/index.ts';

import type { Frame, FrameId, ModelInfo } from '@onart/contracts';
import type { Composer } from '../../../features/compose/index.ts';
import type { ActRefusals, FrameActionId } from '../../../features/frame-actions/index.ts';
import type { MenuEntry, MenuPick } from '../../../shared/ui/index.ts';

/** The value of the base's own row «Прибрати ділянку»: not a frame action, the panel answers it. */
const REMOVE_AREA_ROW = 'remove-area';

/** The value of the mask's own row «Правити ділянку»: it opens the base in the area mode. */
const EDIT_AREA_ROW = 'edit-area';

/** The value of the base's row that makes it the start image, or gives it back to the edit. */
const START_IMAGE_ROW = 'start-image';

/** The value of the row that takes the circle's picture out of the references: a touch screen has no badge, so the menu carries it. */
const REMOVE_REF_ROW = 'remove-ref';

/** «Прибрати», last in every reference circle's menu (the badge's word). */
const removeRefEntry = (): MenuEntry => ({
  value: REMOVE_REF_ROW,
  label: w().web.widgets.cParamsPanel.refs.remove,
  icon: 'close',
});

/** «Прибрати ділянку», on the base and on the mask circle: one row, the × of every removal. */
const removeAreaEntry = (): MenuEntry => ({
  value: REMOVE_AREA_ROW,
  label: w().common.removeArea,
  icon: 'close',
});

/** The mask circle's menu: edit the area in the viewer, or take it off. */
const maskRows = (): readonly MenuEntry[] => [
  { value: EDIT_AREA_ROW, label: w().common.editArea, icon: 'edit-area' },
  removeAreaEntry(),
];

/**
 * Rows of the frame menu that make no sense on a reference circle: the gallery's own (collections, «Збільшити…», «Залишити лише цей», the dialog
 * where frames go), «Дублювати» (a copy would not be in the circle either) and «У референси», for a frame that is among the references already.
 */
const NOT_ON_A_CIRCLE: ReadonlySet<string> = new Set<FrameActionId>([
  'ref',
  'collect',
  'upscale-to',
  'uncollect',
  'keep-only',
  'move',
  'duplicate',
]);

/** A point of the screen. */
interface Point {
  x: number;
  y: number;
}

/**
 * The base circle's row for a model that both edits from a base and starts a frame from an image: «Стартове зображення» makes the base the
 * start image, and while it is (`started`), «Редагувати базу» (the toggle's own word) goes back. No other model has the row.
 */
function startRowOf(info: ModelInfo | undefined, started: boolean): MenuEntry[] {
  if (info === undefined || !editsWithBase(info) || initModeOf(info.modes) === undefined) {
    return [];
  }
  return [
    started
      ? { value: START_IMAGE_ROW, label: w().common.editBase, icon: 'edit' }
      : { value: START_IMAGE_ROW, label: w().common.startWords.image, icon: 'image' },
  ];
}

/** The rows of the base circle: «Прибрати ділянку» while it carries an area, else the start image's row (an area has its own mode). */
const baseRowsOf = (
  info: ModelInfo | undefined,
  draft: { mask: unknown; startImage: boolean },
): MenuEntry[] => (draft.mask === null ? startRowOf(info, draft.startImage) : [removeAreaEntry()]);

/** The menu rows of a circle with these facts left in the frame menu's order. */
const kept = (entries: readonly MenuEntry[]): MenuEntry[] =>
  entries.filter(
    (entry) =>
      typeof entry === 'string' || !('value' in entry) || !NOT_ON_A_CIRCLE.has(entry.value),
  );

/** The groups of rows that have any, split by separators. */
const grouped = (...groups: readonly (readonly MenuEntry[])[]): MenuEntry[] =>
  groups
    .filter((group) => group.length > 0)
    .flatMap((group, at) => (at === 0 ? [...group] : ['sep' as const, ...group]));

/** What the rows of a circle's frame menu depend on besides the frame. */
interface RowFlags {
  /** The acts that apply to the frame but cannot act now (no model of their kind, nothing to whiten). */
  refused: ActRefusals;
  canDetail: boolean;
  anonymous: boolean;
  canDescribe: boolean;
  canParams: boolean;
}

/** The frame menu's rows for a reference that is a frame, from what is known of it (`found`, if its record has come). */
const frameRows = (found: Frame | undefined, flags: RowFlags): MenuEntry[] =>
  frameMenuEntries(1, {
    ...flags,
    allLiked: found?.vote === 'like',
    allDisliked: found?.vote === 'dislike',
    allFavorite: found?.favorite === true,
    sheet: isPhone(),
    withRequest: found === undefined || hasParams(found) ? 1 : 0,
    canCopyImage: canCopyImage(),
    canUpscale: found === undefined || canUpscaleFrame(found),
  });

/** The frame acts a reference circle's menu runs, over the records of the references (`recordOf`; a record not in yet reads as unknown). Call it in `setup`. */
function useReferenceActs(recordOf: (id: string) => Frame | undefined) {
  return useSelectionActions({
    voteOf: (id) => recordOf(id)?.vote,
    favoriteOf: (id) => recordOf(id)?.favorite === true,
    sizeOf: recordOf,
    hasRequest: (id) => {
      const frame = recordOf(id);
      return frame === undefined || hasParams(frame);
    },
    whiteOf: (id) => whiteFactOf(recordOf(id) ?? {}),
  });
}

/**
 * The menu of a reference circle (a right click or a long press): for a frame it is the frame menu, the same rows and acts as on its tile
 * (one menu per object); the base that carries a painted area has «Прибрати ділянку» on top, which drops only the area, the base of a model that both edits and starts from an image has «Стартове зображення» (and back), and the mask circle has
 * «Правити ділянку» and «Прибрати ділянку». Every reference circle ends in «Прибрати» (`remove`, the host's act: the toast offers «Скасувати»); a
 * picture that is no frame of the gallery (an uploaded file) has only that row and the area's. Call it in `setup`.
 */
export function useRefMenu(composer: Composer, remove: (key: string) => void) {
  const draft = useDraftStore();
  const areaActs = useAreaActs();
  const anonymous = useScopeAnonymous();
  const records = useFrameRecords(computed(() => draft.refs.map((entry) => entry.id)));
  const open = ref(false);
  const point = ref<Point>({ x: 0, y: 0 });
  const byTouch = ref(false);
  const asked = ref<string | null>(null);

  const recordOf = (id: string) => records.value.get(id)?.frame;
  const actions = useReferenceActs(recordOf);
  const openCatalog = useOpenHelperCatalog();
  const canDetail = useDetailSupport(
    () => (asked.value === null || asked.value === MASK_CIRCLE ? [] : [asked.value as FrameId]),
    () => draft.modelId,
    () => draft.prompt,
  );

  const circle = computed(() => draft.refs.find((entry) => entry.id === asked.value));
  const frame = computed(() => (asked.value === null ? undefined : recordOf(asked.value)));
  /** The circle is the base: it has its own rows. */
  const baseRows = computed<MenuEntry[]>(() =>
    draft.base && circle.value?.id === draft.refs[0]?.id
      ? baseRowsOf(composer.info.value, draft)
      : [],
  );
  const doors = useIntakeDoors();
  const entries = computed<MenuEntry[]>(() => {
    if (asked.value === MASK_CIRCLE) {
      return draft.mask === null ? [] : [...maskRows()];
    }
    const own = circle.value;
    if (own === undefined) {
      return [];
    }
    const rows =
      own.kind === 'frame'
        ? kept(
            frameRows(frame.value, {
              refused: actions.refusalsOf([own.id as FrameId]),
              canDetail: canDetail.value,
              anonymous: anonymous.value,
              canDescribe: !doors.helperBusy.value,
              canParams: doors.paramsReady.value,
            }),
          )
        : [];
    return grouped(baseRows.value, rows, [removeRefEntry()]);
  });

  /** A right click or a long press on the circle `key`: the menu opens at `at`, unless the circle has nothing to offer. */
  function ask(key: string, at: Point, touched: boolean): void {
    asked.value = key;
    if (entries.value.length === 0) {
      return;
    }
    point.value = at;
    byTouch.value = touched;
    open.value = true;
  }

  function onAction(value: string, pick: MenuPick): void {
    if (value === REMOVE_REF_ROW && asked.value !== null) {
      remove(asked.value);
    } else if (value === START_IMAGE_ROW) {
      areaActs.toggleStartImage();
    } else if (value === REMOVE_AREA_ROW) {
      areaActs.removeMask();
    } else if (value === EDIT_AREA_ROW) {
      areaActs.openBaseArea();
    } else if (catalogKindOf(value) !== null) {
      // a disabled act's way out: «Знайти в каталозі» at the kind its model is missing
      void openCatalog(catalogKindOf(value) ?? 'upscaler');
    } else if (isFrameAction(value) && asked.value !== null) {
      actions.run(value, [asked.value as FrameId], pick);
    }
  }

  return { open, point, byTouch, entries, ask, onAction };
}
