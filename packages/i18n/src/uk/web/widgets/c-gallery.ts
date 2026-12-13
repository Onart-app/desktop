import { common } from '../../common.ts';
import { frame } from '../entities/frame.ts';
import { memory } from '../entities/memory.ts';
import { workspace } from '../entities/workspace.ts';
import { plural } from '../shared/lib/plural.ts';

/** The genitive names of the months, for a day's heading («6 листопада»). */
const MONTHS_GENITIVE = [
  'січня',
  'лютого',
  'березня',
  'квітня',
  'травня',
  'червня',
  'липня',
  'серпня',
  'вересня',
  'жовтня',
  'листопада',
  'грудня',
] as const;

/**
 * The Ukrainian words of `web/widgets/c-gallery`: the toolbar, the tiles, the selection bar, the group heads and the empty views.
 * The acts the gallery shares with the frame menu (save, vote, collect, trash…) read `web.features.frameActions.rows`; the names of the
 * special views read `web.entities.project`.
 */
export const cGallery = {
  /** The author filter: the head over its choices (and its accessible name), the segments' names and what each state shows. */
  author: {
    head: common.author,
    all: 'Усі автори',
    lead: common.mine,
    agent: frame.agent,
    onlyLead: 'Лише мої',
    onlyAgent: 'Лише агента',
  },
  /** The vote filter: the head over its choices, the two buckets and what each state shows. */
  vote: {
    head: 'Кадри',
    liked: common.liked,
    disliked: 'Дизлайкнуті',
    result: {
      all: 'Усі кадри',
      unvoted: 'Без оцінки',
      like: 'Лише вподобані',
      dislike: 'Лише дизлайкнуті',
      notDislike: 'Без дизлайкнутих',
      notLike: 'Без вподобаних',
      voted: 'З оцінкою',
    },
  },
  /** The view switch: the choices in the menu, the head over them and the wide toolbar's button (the view it switches to). */
  view: {
    head: 'Вид',
    rows: 'Рядами',
    tiles: 'Плитками',
    showRows: 'Показати рядами',
    showTiles: 'Показати плитками',
  },
  /** The toolbar: its accessible name, the filter's, the anonymous session's title and the trash's button. */
  toolbar: {
    label: 'Вигляд галереї',
    filter: workspace.look.icons['list-filter'],
    // Heading of the group of frames made in this session (created during it).
    sessionTitle: 'Створено',
    emptyTrash: 'Очистити кошик',
  },
  /** The door that adds pictures, and the overlay a file drag over the window shows. */
  addDoor: {
    add: 'Додати зображення',
    busy: memory.view.loading,
    drop: 'Додати в галерею',
  },
  /** The head of a group: no prompt, an upload's count. */
  groupHead: {
    noPrompt: workspace.look.noIcons,
    /** «Завантажено, 3 кадри». */
    uploaded: (count: number): string => `Завантажено, ${String(count)} ${plural.frame(count)}`,
  },
  /** The heading of a day: today, yesterday, or the date (`month` 0-based). */
  day: {
    today: 'Сьогодні',
    yesterday: 'Вчора',
    date: (day: number, month: number): string => `${String(day)} ${MONTHS_GENITIVE[month] ?? ''}`,
  },
  /** An agent's note: its fold's two states and its frames' thumbnails. */
  note: {
    less: common.less,
    more: common.more,
    openFrame: 'Відкрити кадр',
  },
  /** The pending tile: the rest of the queue and the step of the engine's count. */
  pending: {
    /** The rest while the frame in front is live too. */
    moreQueued: (more: number): string => `ще ${String(more)} у черзі`,
    /** The rest when the frame in front already says it waits. */
    more: (more: number): string => `ще ${String(more)}`,
    /** The state with the engine's step. */
    stateStep: (state: string, step: number, steps: number): string =>
      `${state}, крок ${String(step)} з ${String(steps)}`,
    /** The request's frame in front, for the group's accessible name (the chip writes «2 / 4»). */
    frame: (nth: number, total: number): string => `кадр ${String(nth)} з ${String(total)}`,
  },
  /** The selection bar's own words. */
  selection: {
    label: 'Виділені кадри',
    count: (count: number): string => `${String(count)} виділено`,
    clear: 'Зняти виділення',
  },
  /** The tile: its bar's comment button, its accessible name's parts and its marks. */
  tile: {
    comment: common.comment,
    commentWith: (comment: string): string => `Коментар: ${comment}`,
    /** The «⋯» button of a tile and of the selection bar. */
    menu: 'Меню кадру',
    /** The accessible name's parts, after «Кадр». */
    inTrash: 'у кошику',
    liked: 'подобається',
    disliked: 'не подобається',
    commented: 'з коментарем',
    /** What screen readers hear of the versions' count. */
    versions: (versions: number): string => `Версій: ${String(versions)}`,
  },
  /** What a vision model's read of a frame says on its tile. */
  reading: 'Читаю зображення',
  /** The toast for a frame the view could not find, and one for a drag that failed. */
  revealMissing: 'Кадр не знайдено в колекції',
  dragFailed: 'Не вдалося перетягнути',
  /** A request's cancel row in the menu of a pending tile. */
  cancelRequest: (frames: number): string => `Зняти запит (${String(frames)})`,
  /** The empty views, one line each. */
  empty: {
    trash: 'Кошик порожній',
    // Empty state of a selection (добірка) inside a collection.
    collection: 'Ще немає кадрів у добірці',
    favorites: 'Ще немає обраного',
    found: common.nothingFound,
    disliked: 'Ще немає дизлайкнутих',
    liked: 'Ще немає вподобаних',
    agent: 'Ще немає кадрів агента',
    project: 'Ще немає кадрів',
  },
};
