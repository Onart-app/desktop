import { w } from '../../../shared/i18n/index.ts';
import { authorResultWords, DEFAULT_AUTHOR_FILTER } from '../author-view.ts';
import { ROW_DEFAULT, ROW_MAX, ROW_MIN, ROW_STEP } from '../view-store.ts';
import { DEFAULT_VOTE_VIEW, litSegments, voteResultWords } from '../vote-view.ts';

import type { IconName, MenuEntry } from '../../../shared/ui/index.ts';
import type { AuthorFilter } from '../view-store.ts';
import type { VoteSegment, VoteView } from '../vote-view.ts';
import type { ToolbarControl } from './toolbar-split.ts';

/** The values the gallery's controls hold now: what the «⋯» menu shows chosen. */
export interface ToolbarState {
  filter: VoteView;
  author: AuthorFilter;
  grouped: boolean;
  rowHeight: number;
}

/** The value of the «Очистити кошик» row of the menu (an action row: it asks the gallery, which asks the user once). */
export const EMPTY_TRASH = 'empty-trash';

/** The value of the «Пошук» row of the menu (an action row: it opens the search field in the heading's place). */
export const OPEN_SEARCH = 'open-search';

/** The id of the row-height slider row of the menu. */
export const ROW_HEIGHT_SLIDER = 'row-height';

/**
 * The vote filter's choices, the one table of the inline segments and of the «⋯» menu (three buckets that stick together): `label`
 * is the menu's row and the segment's accessible name. The icons make the menu an icon menu: no check column, the lit rows
 * filled (c-menu-row).
 */
export const voteChoices = (): readonly {
  value: VoteSegment;
  icon: IconName;
  label: string;
}[] => {
  const t = w().web.widgets.cGallery.vote;
  return [
    { value: 'none', icon: 'gallery', label: voteResultWords().unvoted },
    { value: 'like', icon: 'thumb-up', label: t.liked },
    { value: 'dislike', icon: 'thumb-down', label: t.disliked },
  ];
};

/**
 * The author filter's choices, the one table of the inline icon segments and of the menu: `label` is the menu's row,
 * the words of what the state shows (`AUTHOR_RESULT_WORDS`), but «Усі автори»: under the head «Автор», beside «Кадри»'s own «Усі кадри»,
 * the tooltips' words would say it twice. `title` is the segment's accessible name. «Усі» has no segment of its own: both lit is its state.
 */
export const authorChoices = (): readonly {
  value: AuthorFilter;
  icon: IconName;
  label: string;
  title?: string;
}[] => {
  const t = w().web.widgets.cGallery.author;
  const words = authorResultWords();
  return [
    { value: 'all', icon: 'gallery', label: t.all },
    { value: 'user', icon: 'hand', label: words.user, title: t.lead },
    { value: 'agent', icon: 'terminal', label: words.agent, title: t.agent },
  ];
};

/**
 * The view's two choices in the menu (the wide toolbar has one switch button instead): grouped frames are «Рядами», the flowing
 * gallery «Плитками»; a value is `group:<value>`, picked as the filters are. The icons are the switch's own.
 */
const viewChoices = (): readonly { value: 'rows' | 'tiles'; icon: IconName; label: string }[] => {
  const t = w().web.widgets.cGallery.view;
  return [
    { value: 'rows', icon: 'view-rows', label: t.rows },
    { value: 'tiles', icon: 'view-tiles', label: t.tiles },
  ];
};

/** The view's choice the state shows: frames grouped by request are the rows. */
export const viewOf = (grouped: boolean): 'rows' | 'tiles' => (grouped ? 'rows' : 'tiles');

/** The wide toolbar's view switch's icon: the view it switches to. */
export const groupIcon = (grouped: boolean): IconName => (grouped ? 'view-tiles' : 'view-rows');

/** The wide toolbar's view switch's words: the view it switches to. */
export const groupLabel = (grouped: boolean): string =>
  grouped ? w().web.widgets.cGallery.view.showTiles : w().web.widgets.cGallery.view.showRows;

/** The rows a control has in the menu, by control; a choice's value is `<group>:<value>`; the vote rows are checkboxes, the others radios. */
function rows(control: ToolbarControl, state: ToolbarState): MenuEntry[] {
  switch (control) {
    case 'vote':
      return voteChoices().map(({ value, icon, label }) => ({
        value: `vote:${value}`,
        label,
        icon,
      }));
    case 'group':
      return viewChoices().map(({ value, icon, label }) => ({
        value: `group:${value}`,
        label,
        icon,
        radio: true,
      }));
    case 'author':
      return authorChoices().map(({ value, icon, label }) => ({
        value: `author:${value}`,
        label,
        icon,
        radio: true,
      }));
    case 'search':
      return [{ value: OPEN_SEARCH, label: w().common.search, icon: 'search', action: true }];
    case 'empty':
      return [
        {
          value: EMPTY_TRASH,
          label: w().web.widgets.cGallery.toolbar.emptyTrash,
          icon: 'delete-forever',
          action: true,
          danger: true,
        },
      ];
    case 'rowHeight':
      return [
        {
          value: ROW_HEIGHT_SLIDER,
          label: w().common.frameSize,
          slider: {
            current: state.rowHeight,
            min: ROW_MIN,
            max: ROW_MAX,
            step: ROW_STEP,
            defaultValue: ROW_DEFAULT,
          },
        },
      ];
  }
}

/**
 * The menu's sections, each with its head but the first and the last: «Пошук» alone first, then the tile-size slider alone (the same slider as the
 * wide toolbar's, while it stands in the menu at all), then the two filters, then the view's two choices, then the trash view's
 * destructive action alone, last as in every menu. It is the order of recognition, not the order in which
 * controls leave the row (`LEAVING_ORDER`).
 */
const sections = (): readonly { head?: string; controls: readonly ToolbarControl[] }[] => {
  const t = w().web.widgets.cGallery;
  return [
    { controls: ['search'] },
    { controls: ['rowHeight'] },
    { head: t.vote.head, controls: ['vote'] },
    { head: t.author.head, controls: ['author'] },
    { head: t.view.head, controls: ['group'] },
    { controls: ['empty'] },
  ];
};

/**
 * The «⋯» menu of the toolbar: the controls that left the row, as the same choices their
 * inline form offers, in `sections` with a divider between them. A section holds only the controls that left.
 */
export function toolbarMenuEntries(
  more: readonly ToolbarControl[],
  state: ToolbarState,
): MenuEntry[] {
  const drawn = sections()
    .map(({ head, controls }) => ({
      head,
      left: controls.filter((control) => more.includes(control)),
    }))
    .filter(({ left }) => left.length > 0);
  return drawn.flatMap(({ head, left }, i) => [
    ...(i > 0 ? (['sep'] as const) : []),
    ...(head === undefined ? [] : [{ head }]),
    ...left.flatMap((control) => rows(control, state)),
  ]);
}

/** The values the menu shows chosen: the lit vote segments (they stick together), and one per other group of choices. */
export function toolbarChecked(state: ToolbarState): string[] {
  return [
    ...litSegments(state.filter).map((segment) => `vote:${segment}`),
    `author:${state.author}`,
    `group:${viewOf(state.grouped)}`,
  ];
}

/** A filter that left the row is not at its default: the «⋯» is lit, so a narrow row still says the gallery is filtered. */
export function moreFiltered(more: readonly ToolbarControl[], state: ToolbarState): boolean {
  return (
    (more.includes('vote') && state.filter !== DEFAULT_VOTE_VIEW) ||
    (more.includes('author') && state.author !== DEFAULT_AUTHOR_FILTER)
  );
}
