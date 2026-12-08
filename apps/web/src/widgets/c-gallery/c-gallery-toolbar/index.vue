<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref } from 'vue';

import { PROJECT_NAME_MAX } from '@onart/contracts';

import { w } from '../../../shared/i18n/index.ts';

import {
  isCut,
  PHONE_QUERY,
  shortcutKeys,
  useMediaQuery,
  joinKeys,
} from '../../../shared/lib/index.ts';
import { folderMissing } from '../../../entities/project/index.ts';
import {
  CButton,
  CIcon,
  CIconButton,
  CMoreMenu,
  CNameField,
  CSearchField,
  CSegmented,
  CSlider,
  CTooltip,
} from '../../../shared/ui/index.ts';
import {
  authorLit,
  authorSegmentHint,
  pressAuthorSegment,
  pressedAuthorRun,
} from '../author-view.ts';
import { ROW_DEFAULT, ROW_MAX, ROW_MIN, ROW_STEP } from '../view-store.ts';
import { litSegments, pressedRun, pressVoteSegment, voteSegmentHint } from '../vote-view.ts';
import {
  authorChoices,
  EMPTY_TRASH,
  groupIcon,
  groupLabel,
  moreFiltered,
  OPEN_SEARCH,
  ROW_HEIGHT_SLIDER,
  toolbarChecked,
  toolbarMenuEntries,
  viewOf,
  voteChoices,
} from './toolbar-menu.ts';
import { splitToolbar } from './toolbar-split.ts';

import type { AuthorSegment } from '../author-view.ts';
import type { AuthorFilter } from '../view-store.ts';
import type { VoteSegment, VoteView } from '../vote-view.ts';
import type { ToolbarControl, ToolbarMeasure } from './toolbar-split.ts';

/**
 * `<c-gallery-toolbar title="Банер" count="14" v-model:filter v-model:author v-model:grouped v-model:row-height />` —
 * the gallery's tool row:the project's name and, where the panel does not say it (folded), how many frames it shows as a bare number, with the collection chooser (`chooser`) after them; the vote filter «Без оцінки · Вподобані ·
 * Дизлайкнуті» (three icon segments that stick together, «Без оцінки» and «Вподобані» lit by default: a press toggles one, the only lit one stays, `pressVoteSegment`; their background divides in two over a pair that is not adjacent), the view switch («Показати рядами» / «Показати плитками»), the author filter (two icon segments, the hand «Мої» and the terminal «Агент», both lit by default; a press toggles one, the last lit one stays, `pressAuthorSegment`) and the tile-size slider
 * with its two grid icons inside; on a phone the first row keeps the name with the first two controls and the second
 * holds the author filter, and there is no slider. The filters and the grouping are hidden in the all-projects view
 * (`projectView` false), where everything is
 * liked and there is no request to group by. In the trash view (`projectView` false too) «Очистити кошик»
 * stands before the slider while `emptiable`: a quiet text button in the destructive tone (it asks once, the gallery
 * owns the question); it is the last of the trash view to leave for the «⋯» (a row of that menu, red, alone at its end).
 * In a project view the name is the rename field (`rename` is given, as the
 * profile's name in the parameters' head): a borderless `c-name-field` in the title type, as wide as the name,
 * the count after it on the baseline; ✓ (36 px, like the wells) takes the count's place once the name differs.
 * The parent places it. The row is one line at every width: the name keeps its least width
 * (it never makes the row taller while it is typed: the field scrolls its text inside; a name that is cut shows in full as
 * the heading's `c-tooltip` while the pointer is on it) and the controls that do not fit beside it leave for the row's «⋯»
 * (`more`, last), the same choices in a `c-menu`: the tile size (the same `c-slider compact`, first in that menu with no head) leaves first, then the author
 * filter, then the view switch (two choices there, «Рядами» and «Плитками», the chosen one filled), and the vote filter, the most used, last. `splitToolbar` decides by the row's own measured width and its parts' measured widths
 * (`measure`, from the DOM), never by the device. The «⋯» is lit with the catalog's dot while a filter that left the row is
 * not at its default. In the anonymous session (`anonymous`) the row has no vote filter (no votes) and no author filter (no agent reaches it).
 * The `lead` slot begins the line (the session's head: the row measures it as part of its own padding), its height the line's.
 * The row draws what can work: the author filter only where the project holds frames of two authors (`authors`); a project with no frames (`bare`) keeps the name alone; the vote
 * filter and the tile-size slider otherwise. The vote filter's chips carry how many frames they hold (`voteCounts`, «Без оцінки» too). The slider
 * is as high as the wells beside it, 240 px wide (it leaves for the «⋯» before it would shrink), moves to the point clicked, and its end icons step (`step`: the gallery's
 * own «+» and «−»); its tooltip names it with those keys.
 */
const props = withDefaults(
  defineProps<{
    /** The heading: the project's name, «Обране», «Кошик», «Створено» in the anonymous session; '' draws none. */
    title: string;
    /** The frames shown, bare and short: `14`, `120+`; '' draws none (the open panel's row already says it). */
    count: string;
    /** The collection chooser is drawn after the name (the panel is folded): a press says `choose` with the button. */
    chooser?: boolean;
    /** Stores a new name for the project on screen; absent where the title is plain text («Обране», «Кошик»). */
    rename?: ((name: string) => Promise<boolean>) | undefined;
    /** Whether a typed name is another project's: the rename field says so as it is typed. */
    taken?: ((name: string) => boolean) | undefined;
    /** A single project is on screen (not «Обране»). */
    projectView: boolean;
    /** The trash has frames and this device may delete them for good: «Очистити кошик» is drawn. */
    emptiable?: boolean;
    /** The anonymous session: no votes and no agent, so its row has neither the vote filter nor the author filter. */
    anonymous?: boolean;
    /** The project on screen holds frames of two authors, has none, or an author filter is in force: the author filter is drawn. */
    authors?: boolean;
    /** How many frames each chip of the vote filter holds, short (`12`, `500+`); a chip without an entry shows no count. */
    voteCounts?: Readonly<Partial<Record<VoteSegment, string | null>>>;
    /** The project holds no frame and no cut is in force: the row keeps the name alone, since no filter, grouping or size can do anything yet. */
    bare?: boolean;
    /** The project's folder is gone: its icon stands beside the name, with the loss in its tooltip. */
    lost?: boolean;
    /** This device may point the project at another folder: the lost icon is a button (`relocate`). */
    canRelocate?: boolean;
  }>(),
  { authors: true, voteCounts: () => ({}) },
);

const emit = defineEmits<{
  /** «Очистити кошик» was pressed. */
  empty: [];
  /** The lost-folder icon was pressed: the page opens the folder dialog. */
  relocate: [];
  /** The chooser after the name was pressed: the page lists the workspace's collections from `anchor`. */
  choose: [anchor: HTMLElement];
  /** An end icon of the size slider was pressed: -1 for smaller tiles, 1 for larger ones. */
  step: [direction: 1 | -1];
}>();

const filter = defineModel<VoteView>('filter', { required: true });
const author = defineModel<AuthorFilter>('author', { required: true });
const grouped = defineModel<boolean>('grouped', { required: true });
const rowHeight = defineModel<number>('rowHeight', { required: true });
/** The search field stands in the heading's place. */
const searching = defineModel<boolean>('searching', { default: false });
/** The applied search text: the gallery narrows its feed by it; '' is no search. */
const search = defineModel<string>('search', { default: '' });
const searchField = ref<InstanceType<typeof CSearchField> | null>(null);

/** Puts the search field in the heading's place and focuses it (the icon, Ctrl+F, the «⋯» menu's row). */
async function openSearch(): Promise<void> {
  searching.value = true;
  await nextTick();
  searchField.value?.focus();
}

/** Puts the field away and the text with it: the feed is the one it was. */
function closeSearch(): void {
  search.value = '';
  searching.value = false;
}
defineExpose({ openSearch });

/** The lost-folder icon of a device that cannot change the folder: the tooltip's target. */
const lostEl = ref<HTMLElement | null>(null);
/** The heading's name, or its field's input: the element that clips a long name. */
const titleEl = ref<HTMLElement | null>(null);
/** The name is cut right now (kept current with the row, ahead of the pointer: `c-tooltip` arms on the first pointer-over), so the heading carries it as its tooltip. */
const cut = ref(false);
/** The name is being typed: the field shows what the user writes, not the stored name, so it has no tooltip. */
const typing = ref(false);

function measureTitle(): void {
  const root = titleEl.value;
  const box = root?.querySelector('input') ?? root;
  cut.value = isCut(box);
}

/** A press on the chooser's chevron: the page lists the collections from the button. */
function onChoose(event: MouseEvent): void {
  emit('choose', event.currentTarget as HTMLElement);
}

function stopTyping(): void {
  typing.value = false;
  measureTitle();
}

/**
 * The three segments (`VOTE_CHOICES`, the menu's table). `title` is the accessible name and stays; `hint` is the tooltip and
 * says what a press shows now (`voteSegmentHint`).
 */
const FILTERS = computed(() => {
  const state = filter.value;
  return voteChoices().map(({ value, icon, label }) => ({
    value,
    icon,
    title: label,
    hint: voteSegmentHint(state, value),
    count: props.voteCounts[value] ?? undefined,
  }));
});

/** The two icon segments of the author filter (the hand, the terminal); `hint` says what a press shows now (`authorSegmentHint`). */
const AUTHORS = computed(() => {
  const state = author.value;
  return authorChoices().flatMap(({ value, icon, label, title }) =>
    value === 'all'
      ? []
      : [{ value, icon, title: title ?? label, hint: authorSegmentHint(state, value) }],
  );
});
/** The segment lit alone and the run lit together for the author on screen. */
const authorShown = computed(() => authorLit(author.value));

/** The row's own box and the name's, and what the row measured of itself (`ToolbarMeasure`; `Infinity`: unmeasured, everything stands in the row). */
const root = ref<HTMLElement | null>(null);
const headingEl = ref<HTMLElement | null>(null);
const width = ref(Number.POSITIVE_INFINITY);
const measured = ref<ToolbarMeasure>({});
let observer: ResizeObserver | undefined;

/** A computed length in px, or nothing while the page has no layout. */
function px(value: string): number | undefined {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Reads the row's own sizes from the DOM — the stylesheet owns them, the split only reads: its width, side padding and gap,
 * the name's least width, and every part's `offsetWidth` while it stands in the row (a part that left keeps the width it had).
 */
function measure(): void {
  const el = root.value;
  if (el === null || el.clientWidth === 0) {
    return;
  }
  const style = getComputedStyle(el);
  // the session's head stands before the name (`lead`) and takes its room, its gap and the gap's margin from the row: the room is
  // what lies between the row's padding and the name
  const lead = el.querySelector<HTMLElement>('[data-toolbar-lead]');
  const leadRoom =
    lead === null || headingEl.value === null
      ? 0
      : headingEl.value.getBoundingClientRect().left -
        el.getBoundingClientRect().left -
        el.clientLeft -
        (px(style.paddingLeft) ?? 0);
  const sides = (px(style.paddingLeft) ?? 0) + (px(style.paddingRight) ?? 0) + leadRoom;
  const widths: Record<string, number> = { ...measured.value.widths };
  for (const part of el.querySelectorAll<HTMLElement>('[data-toolbar-part]')) {
    if (part.offsetWidth > 0 && part.dataset.toolbarPart !== undefined) {
      widths[part.dataset.toolbarPart] = part.offsetWidth;
    }
  }
  const floor = px(style.getPropertyValue('--c-gallery-toolbar-title-min'));
  const natural = naturalHeading();
  // the name needs what it really is: a short name leaves the controls their room, a long one never more than its floor (it ends in «…»)
  const title = floor === undefined || natural === undefined ? floor : Math.min(floor, natural);
  const gap = px(style.columnGap);
  const next: ToolbarMeasure = {
    widths,
    ...(sides > 0 ? { padding: sides } : {}),
    ...(gap === undefined ? {} : { gap }),
    ...(title === undefined ? {} : { title }),
  };
  width.value = el.clientWidth;
  if (JSON.stringify(next) !== JSON.stringify(measured.value)) {
    measured.value = next;
  }
}

/**
 * How wide the heading would be with nothing cut: the name's own text (the field's input, or the plain title) and what stands beside it
 * (the count, the chooser, the lost-folder icon); `undefined` while the heading has no name drawn (the search field stands there) or no layout.
 */
function naturalHeading(): number | undefined {
  const heading = headingEl.value;
  const name = titleEl.value;
  if (heading === null || name === null) {
    return undefined;
  }
  const input = name.querySelector('input');
  const own =
    input === null ? name.scrollWidth : name.offsetWidth - input.clientWidth + input.scrollWidth;
  let beside = 0;
  for (const child of heading.children) {
    beside += child === name ? 0 : (child as HTMLElement).offsetWidth;
  }
  const whole = own + beside;
  return whole > 0 ? whole : undefined;
}

/** The row and the name, measured together: the name's cut follows the row's width and the name itself. */
function remeasure(): void {
  measure();
  measureTitle();
}

onMounted(() => {
  remeasure();
  if (root.value !== null && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(remeasure);
    observer.observe(root.value);
  }
});
// a part that has just entered the row (or the «⋯» that has just appeared) is measured on the render that drew it
onUpdated(remeasure);
onBeforeUnmount(() => {
  observer?.disconnect();
});

/**
 * Every control the row has now: the filters belong to a project view only, and each is there only while it can work: no votes in the
 * anonymous session, the author filter only with two authors (or none: an empty project keeps its whole head).
 */
const controls = computed<readonly ToolbarControl[]>(() => {
  if (!props.projectView) {
    return props.emptiable === true ? ['search', 'rowHeight', 'empty'] : ['search', 'rowHeight'];
  }
  if (props.bare === true) {
    return [];
  }
  const session = props.anonymous === true;
  return [
    'search',
    ...(!session ? (['vote'] as const) : []),
    // a search shows tiles: the switch to the rows is back when the text goes
    ...(search.value.trim() === '' ? (['group'] as const) : []),
    ...(props.authors && !session ? (['author'] as const) : []),
    'rowHeight',
  ];
});
const phone = useMediaQuery(PHONE_QUERY);
const split = computed(() =>
  splitToolbar(width.value, controls.value, measured.value, phone.value),
);
const inRow = (control: ToolbarControl): boolean => split.value.inline.includes(control);

const state = computed(() => ({
  filter: filter.value,
  author: author.value,
  grouped: grouped.value,
  rowHeight: rowHeight.value,
}));
const entries = computed(() => toolbarMenuEntries(split.value.more, state.value));
/** The values the menu shows chosen: one per group of choices. */
const checked = computed(() => toolbarChecked(state.value));
const filtered = computed(() => moreFiltered(split.value.more, state.value));
/** The segments lit together for the state on screen. */
const lit = computed(() => litSegments(filter.value));

/** A press on a segment of the vote filter: a toggle, also on the lit one. */
function onSegment(value: string): void {
  filter.value = pressVoteSegment(filter.value, value as VoteSegment);
}

/** A press on a segment of the author filter: a toggle (the lone lit segment stays). */
function onAuthor(value: string): void {
  author.value = pressAuthorSegment(author.value, value as AuthorSegment);
}

/**
 * A row was picked in the multi menu. A vote row is a checkbox that follows the segments' own press rule (`pressVoteSegment`), lit
 * or not; a choice row of another group replaces its group's value (picking the chosen one keeps it).
 */
function onMenu(values: string | readonly string[] | null): void {
  const next = typeof values === 'string' ? [values] : [...(values ?? [])];
  const pressed = [
    ...next.filter((value) => !checked.value.includes(value)),
    ...checked.value.filter((value) => !next.includes(value)),
  ].find((value) => value.startsWith('vote:'));
  const added = next.find((value) => !checked.value.includes(value));
  if (pressed !== undefined) {
    onSegment(pressed.slice('vote:'.length));
  } else if (added?.startsWith('author:') === true) {
    author.value = added.slice('author:'.length) as AuthorFilter;
  } else if (added?.startsWith('group:') === true) {
    grouped.value = added === `group:${viewOf(true)}`;
  }
}

/** An action row of the menu was picked: «Очистити кошик», «Пошук». */
function onAction(value: string): void {
  if (value === EMPTY_TRASH) {
    emit('empty');
  } else if (value === OPEN_SEARCH) {
    void openSearch();
  }
}

/** The slider row of the menu moved. */
function onSlide(id: string, value: number): void {
  if (id === ROW_HEIGHT_SLIDER) {
    rowHeight.value = value;
  }
}

/** The size slider's box, for its tooltip. */
const sizeSlider = ref<InstanceType<typeof CSlider> | null>(null);
const sizeTarget = computed<HTMLElement | null>(() => {
  const el: unknown = sizeSlider.value?.$el;
  return el instanceof HTMLElement ? el : null;
});
/** The keys that step the tile size, drawn beside its name. */
const SIZE_KEYS = joinKeys(shortcutKeys('gallery.rows-less'), shortcutKeys('gallery.rows-more'));
/** The words of the gallery and of the collections list, read while drawing. */
const t = () => w().web.widgets.cGallery;
const project = () => w().web.entities.project;
</script>

<template>
  <div ref="root" class="c-gallery-toolbar" role="toolbar" :aria-label="t().toolbar.label">
    <div v-if="$slots.lead" class="c-gallery-toolbar__lead" data-toolbar-lead>
      <slot name="lead" />
    </div>
    <div
      ref="headingEl"
      class="c-gallery-toolbar__heading"
      :class="{
        'c-gallery-toolbar__heading_led': $slots.lead !== undefined,
        'c-gallery-toolbar__heading_chooser': chooser === true,
        'c-gallery-toolbar__heading_lost': lost === true,
      }"
    >
      <c-search-field
        v-if="searching"
        ref="searchField"
        class="c-gallery-toolbar__search"
        closable
        testid="gallery-search"
        :search="search"
        @update:search="(text) => (search = text)"
        @close="closeSearch"
      />
      <h1
        v-else-if="rename !== undefined"
        ref="titleEl"
        class="c-gallery-toolbar__title c-gallery-toolbar__title_field"
        @focusin="typing = true"
        @focusout="stopTyping"
      >
        <c-name-field
          text="title"
          :label="project().nameLabel"
          :name="title"
          :maxlength="PROJECT_NAME_MAX"
          :save="rename"
          :taken="taken"
        >
          <!-- the chevron follows the name's text, the count (or the ✓) follows the chevron -->
          <template v-if="chooser === true" #trail>
            <c-icon-button
              class="c-gallery-toolbar__chooser"
              icon="chevron-down"
              :label="project().collections"
              size="compact"
              bare
              aria-haspopup="menu"
              data-testid="collection-chooser"
              @click="onChoose"
            />
          </template>
          <template #aside>
            <span v-if="count !== ''" class="c-gallery-toolbar__count">{{ count }}</span>
          </template>
        </c-name-field>
      </h1>
      <template v-else>
        <h1 v-if="title !== ''" ref="titleEl" class="c-gallery-toolbar__title">
          {{ title }}
        </h1>
        <c-icon-button
          v-if="chooser === true"
          class="c-gallery-toolbar__chooser"
          icon="chevron-down"
          :label="project().collections"
          size="compact"
          bare
          aria-haspopup="menu"
          data-testid="collection-chooser"
          @click="onChoose"
        />
        <span v-if="count !== ''" class="c-gallery-toolbar__count">{{ count }}</span>
      </template>
      <c-tooltip :target="titleEl" :text="cut && !typing ? title : ''" />
      <!-- the folder is gone: the head's own icon says it, the press (on the PC) points the project at another -->
      <c-icon-button
        v-if="lost === true && canRelocate === true && !searching"
        class="c-gallery-toolbar__lost"
        icon="project-lost"
        size="compact"
        :label="w().common.changeFolder"
        :hint="folderMissing()"
        data-testid="gallery-lost"
        @click="emit('relocate')"
      />
      <span
        v-else-if="lost === true && !searching"
        ref="lostEl"
        class="c-gallery-toolbar__lost c-gallery-toolbar__lost_fact"
        data-testid="gallery-lost"
      >
        <c-icon name="project-lost" />
        <c-tooltip :target="lostEl" :text="folderMissing()" />
      </span>
    </div>
    <c-icon-button
      v-if="inRow('search') && !searching"
      data-toolbar-part="search"
      icon="search"
      :label="w().common.search"
      :kbd="shortcutKeys('gallery.search')"
      data-testid="gallery-search-open"
      @click="openSearch"
    />
    <template v-if="projectView">
      <c-segmented
        v-if="inRow('vote')"
        data-toolbar-part="vote"
        :model-value="lit[0] ?? 'none'"
        class="c-gallery-toolbar__filter"
        :options="FILTERS"
        :range="lit"
        :preview="(value) => pressedRun(filter, value as VoteSegment)"
        :label="t().toolbar.filter"
        @pick="onSegment"
      />
      <!-- the author filter comes and goes with the project's authors, so it stands before the view switch and the slider: they keep their x -->
      <c-segmented
        v-if="inRow('author')"
        data-toolbar-part="author"
        :model-value="authorShown.chosen"
        class="c-gallery-toolbar__author"
        :options="AUTHORS"
        :range="authorShown.range"
        :preview="(value) => pressedAuthorRun(author, value as AuthorSegment)"
        :label="t().author.head"
        @pick="onAuthor"
      />
      <!-- the view switch shows the view it switches to, so it has no pressed state -->
      <c-icon-button
        v-if="inRow('group')"
        data-toolbar-part="group"
        :icon="groupIcon(grouped)"
        :label="groupLabel(grouped)"
        @click="grouped = !grouped"
      />
    </template>
    <c-button
      v-if="inRow('empty')"
      data-toolbar-part="empty"
      class="c-gallery-toolbar__empty"
      quiet
      danger
      compact
      data-testid="empty-trash"
      @click="emit('empty')"
    >
      {{ t().toolbar.emptyTrash }}
    </c-button>
    <template v-if="inRow('rowHeight')">
      <c-slider
        ref="sizeSlider"
        data-toolbar-part="rowHeight"
        v-model="rowHeight"
        class="c-gallery-toolbar__size"
        :label="w().common.frameSize"
        compact
        step-icons
        :min="ROW_MIN"
        :max="ROW_MAX"
        :step="ROW_STEP"
        :default-value="ROW_DEFAULT"
        @nudge="(direction) => emit('step', direction)"
      />
      <c-tooltip :target="sizeTarget" :text="w().common.frameSize" :kbd="SIZE_KEYS" />
    </template>
    <c-more-menu
      v-if="split.more.length > 0"
      class="c-gallery-toolbar__more"
      data-toolbar-part="more"
      testid="toolbar-more"
      mode="multi"
      :model-value="checked"
      :entries="entries"
      :badge="filtered"
      :min-width="220"
      @update:model-value="onMenu"
      @pick="onAction"
      @slide="onSlide"
    />
  </div>
</template>

<style lang="sass" scoped>
// one line (what does not fit is in the «⋯», `splitToolbar`)
// the head on the side panels' grey, and one height for its controls: a well's, the size slider's, the button's and the icon buttons' (`+row`)
.c-gallery-toolbar
  +row(control-md)
  +surface(panel)
  display: flex
  flex-wrap: nowrap
  gap: space(3)
  min-width: 0
  +panel-head-height
  // `--gallery-head-inset`: room the page leaves for the collapsed projects panel's toggle (unset: none)
  padding: 0 space(4)
  // a variable because the lint rule takes only variables as a value, not a calc
  --c-gallery-toolbar-left: calc(#{space(4)} + var(--gallery-head-inset, 0px))
  padding-left: var(--c-gallery-toolbar-left)
  // the least room the name asks for before a control leaves (the heading itself may shrink below it)
  --c-gallery-toolbar-title-min: #{size(toolbar-title-min)}
  +hairline(bottom)

.c-gallery-toolbar__heading
  display: flex
  // the name asks for the room it has and keeps it while the size slider can still shrink; a hundred to one is the slider's share of the squeeze
  flex: 1 1 auto
  align-items: baseline
  // the count stands close to its name: the next step down of the scale
  gap: space(1)
  // the name asks for this much room (`--c-gallery-toolbar-title-min`, read by the split): the controls leave for the «⋯» before they squeeze it
  // out, and where even the «⋯» alone leaves less, the name is cut rather than a control pushed past the row's edge
  min-width: 0
  // the phone's line also holds the workspace's head and the «⋯»: the projects panel's head leaves exactly this much of the line (its own `max-width`)
  +phone
    min-width: size(toolbar-title-min) * .8

// the session's head begins the line and runs the line's full height
.c-gallery-toolbar__lead
  display: flex
  flex: none
  align-self: stretch

// the title after the head stands the 20 px from the head's edge (the separator, the panel's edge) that a project's name stands from the panel's;
// the phone's line keeps its own gap
.c-gallery-toolbar__heading_led
  margin-left: space(2)
  // the phone's session line keeps its own layout: the head and the count, no title, so no room is kept for one
  +phone
    margin-left: 0
    min-width: 0

.c-gallery-toolbar__heading_led .c-gallery-toolbar__title
  +phone(display, none)

.c-gallery-toolbar__title
  min-width: 0
  height: lh(3)
  +text(title)
  +truncate

// the title that holds the rename field: the field truncates itself, and the heading does not clip the ✓ (32 px, taller than the line)
.c-gallery-toolbar__title_field
  display: flex
  align-items: center
  overflow: visible
  text-overflow: clip

// the search field takes the heading's whole room, as high as the wells beside it
.c-gallery-toolbar__search
  flex: 1 1 auto
  height: row-h(icon-btn)

.c-gallery-toolbar__count
  +text(hint)
  font-variant-numeric: tabular-nums
  white-space: nowrap

// the lost folder's button is taller than the name: on a baseline the name would ride up, so this line centres
.c-gallery-toolbar__heading_lost
  align-items: center

// the lost folder's icon follows the name and the count on the heading's line; a guest's is a fact, an icon alone
.c-gallery-toolbar__lost
  flex: none
  align-self: center

.c-gallery-toolbar__lost_fact
  display: inline-flex
  +tone(2, icon)

// one row at every width: what does not fit leaves for the «⋯» (`splitToolbar`), so nothing wraps
// …and on the phone it ends the line by its glyph, on the line the tiles end on
.c-gallery-toolbar__more
  display: inline-flex
  flex: none
  +phone
    +edge(right)

.c-gallery-toolbar__filter,
.c-gallery-toolbar__author,
.c-gallery-toolbar__empty
  flex: none

// the size slider keeps its decided width: where it does not fit it leaves for the «⋯» (`splitToolbar`) and the name's end goes last
.c-gallery-toolbar .c-gallery-toolbar__size
  flex: none
  width: size(slider-compact-w)

// the ✓ of the name field stands level with the wells: the field's baseline alignment put its slot a pixel low (the count's text baseline is
// above the title's), so the slot is centred on the line instead
.c-gallery-toolbar__title_field :deep(.c-name-field__slot)
  align-self: center

// …and the field's own gap to the count (its aside) is the heading's, measured from the name's text: the box keeps the caret's room (`size(ring)`)
// after the text, so without a chooser between them the gap gives that room back (with one, the chooser's own margin does)
.c-gallery-toolbar__title_field
  // a variable because the lint rule takes only variables as a value, not a calc
  --c-gallery-toolbar-name-max: calc(100% + #{space(1)})

.c-gallery-toolbar__title_field :deep(.c-name-field)
  gap: space(1) - size(ring)
  // a name cut by the filters ends in «…» one row gap before them: the field's own room after the text (the caret's ring and the gap to its
  // empty slot, `space(1)` together) may stand in the heading's gap, so the «…» is at the heading's end less the row gap
  flex-shrink: 0
  max-width: var(--c-gallery-toolbar-name-max)

// the chooser's chevron has a box of the title's line (the xs step, 24 px, as high as the name's input), its glyph in the middle: the glyph's inset
// to the box's edge is part of the 4 px the name's text stands from the glyph and the glyph from the count, so what is left of `space(1)` is
// the gap of the heading (and of the name field, whose trail slot begins where the text ends)
$chooser-inset: (size(icon-btn-sm) - size(icon-sm)) * .5
$chooser-gap: space(1) - $chooser-inset

.c-gallery-toolbar__heading_chooser,
.c-gallery-toolbar__heading_chooser :deep(.c-name-field)
  gap: $chooser-gap

.c-gallery-toolbar__chooser
  flex: none
  align-self: center
  // the chevron stands on the name's line (the field is as high as its text): on the phone a finger's target is a transparent layer round it
  +touch-layer(size(control-xs))
</style>
