<script setup lang="ts">
import { computed } from 'vue';

import { PHONE_QUERY, useMediaQuery, useMenuAsk } from '../../lib/index.ts';
import CDivider from '../c-divider/index.vue';
import CHubAction from '../c-hub-action/index.vue';
import CHubName from '../c-hub-name/index.vue';
import CHubThumb from '../c-hub-thumb/index.vue';
import CProviderLogo from '../c-provider-logo/index.vue';
import CCatalogFacts from './c-catalog-facts/index.vue';
import CCatalogMarks from './c-catalog-marks/index.vue';
import CCatalogStats from './c-catalog-stats/index.vue';

import type { PressPoint } from '../../lib/index.ts';
import type { IconName } from '../icons/registry.ts';
import type { Provider } from '@onart/contracts';
import type { CatalogFact, CatalogStats, HeadMark } from './catalog-card-types.ts';

/**
 * `<c-catalog-card test-prefix="llm" id="owner/repo" name="Qwen3.5-4B" :marks :stats :facts :word :size action="download" label="…" />` — one
 * model of a catalog's list, the user's card, the page's head in a list: a square picture as tall as its two lines, a full-width hairline above, room inside, and

 *     [thumb]  [logo] Name [marks]                        ♡ likes   🔥 downloads
 *              ────────────── inset hairline ──────────────
 *              tag · tag · tag (an icon and its word each)                [size ⬇]

 * `provider` puts the provider's logo (`c-provider-logo`) before the name. The `marks` (`c-catalog-marks`) follow the name as 18 px icons with tooltips: the crown, how the model runs here, its reasons, 18+ — never a word. Every row packs: the facts line
 * (`c-catalog-facts`) and the likes and downloads (`c-catalog-stats`) are as wide as their content, 12 px apart, from the row's start; a missing mark takes no room. The download is one button at the second line's end
 * (`c-hub-action`: the size and the icon after it; running, the percent and ×; installed, «✓ size»): `size` is its caption while no running `word` («у черзі», «42%», «не вдалося») stands in its place, `hint` the word's reason.
 * The trailing slot holds its 32 px height in every state, so a finished download does not move the card. Attributes and placing classes land on the `li`. With `menu` the card asks for its context menu (`menu` with the point: a
 * right click, the menu key, a long press) — the installed model's «Видалити»; without it the browser's own menu stays.
 * `closed` is a card that opens nothing (a template not built into a model yet): plain name, no pointer, no hover fill.
 * `still` is the same card on the model's page, in its main block: nothing opens, it draws no name, no slot, no rule, no hover fill, no pointer, no menu, and no box of its own: its picture (spanning the block's rows) and the facts row are items of the grid of the page's main block (`c-hub-detail`), which has the head row, with the name, the marks, the stats and ↗, in its first row. On the phone the stats join the facts row (`c-catalog-facts` holds them), as the settings bar has the «Назад».
 * Test ids: `<test-prefix>-row-<id>` (the `li`), `-name`, `-mark`, `-stats`, `-likes`, `-downloads`, `-facts`, `-fact-<slot>`, `-word`, `-size`, `-installed`, `-download`, `-cancel`; the name button carries `data-<test-prefix>-row="<id>"`, the keyboard stop.
 */
const props = withDefaults(
  defineProps<{
    testPrefix: string;
    /** The row's key: what `open` / `download` / `cancel` say and the name button's attribute. */
    id: string;
    name: string;
    /** The name button's hover (the repo's full name). */
    title?: string | undefined;
    /** The icons after the name, each with its tooltip. */
    marks?: readonly HeadMark[];
    stats?: CatalogStats | undefined;
    /** Where the row's list comes from: its logo stands at the start of the name's row. */
    provider?: Provider | undefined;
    /** The second line's tags. */
    facts?: readonly CatalogFact[];
    /** The running word («у черзі», «42%», «не вдалося»), shown in the button's place of the size, or null. */
    word?: string | null;
    /** The word's hover, one Ukrainian line. */
    hint?: string | undefined;
    /** The button's caption while no word runs: the size, empty when unknown. */
    size?: string;
    /** The trailing button; null leaves only the caption. */
    action?: 'download' | 'cancel' | 'installed' | null;
    /** The button's accessible name and tooltip. */
    label?: string;
    /** Why the button is refused on this device (`c-hub-action`'s `refused`). */
    refused?: string | undefined;
    /** The button wears a lock (`c-hub-action`'s `locked`). */
    locked?: true | undefined;
    /** The thumbnail's URL, already sized (`hubImageUrl(…, { w: 256 })`); none draws the placeholder icon. */
    thumb?: string | undefined;
    /** The author's picture (`ownerPictureUrl`), behind `thumb`: shown when the model has no picture of its own or it fails; the icon only when this fails too. */
    ownerThumb?: string | undefined;
    /** The placeholder icon of a missing or broken picture (default `lora`). */
    thumbIcon?: IconName;
    /** The card has a context menu of the caller's (the installed model's). */
    menu?: boolean;
    /** The caller's menu is open for this card: it stays lit, as the list rows' do. */
    menuOpen?: boolean;
    /** The card of a model's page: the list's card as a picture of the model, not a row of the list: nothing opens, no hover, no menu. */
    still?: boolean;
    /** The card opens nothing (a template the studio cannot build yet): a name that is plain text, no pointer and no hover fill; the rest reads as any row's. */
    closed?: boolean;
  }>(),
  {
    title: undefined,
    marks: () => [],
    stats: undefined,
    provider: undefined,
    facts: () => [],
    word: null,
    hint: undefined,
    size: '',
    action: null,
    label: '',
    thumb: undefined,
    ownerThumb: undefined,
    thumbIcon: 'lora',
    menu: false,
    menuOpen: false,
    still: false,
    closed: false,
  },
);
const emit = defineEmits<{
  open: [id: string];
  download: [id: string];
  cancel: [id: string];
  menu: [id: string, point: PressPoint, byTouch: boolean];
}>();
defineSlots<{ trailing?: () => unknown }>();

/** The settings bar has the phone's «Назад»; the page's stats then stand in the facts row. */
const phone = useMediaQuery(PHONE_QUERY);

const menuAsk = useMenuAsk((point, byTouch) => {
  emit('menu', props.id, point, byTouch);
}, 16);
const onContextMenu = (event: MouseEvent): void => {
  if (props.menu) {
    menuAsk.onContextMenu(event);
  }
};
const onPointerDown = (event: PointerEvent): void => {
  if (props.menu) {
    menuAsk.press.start(event);
  }
};
const onPointerMove = (event: PointerEvent): void => {
  if (props.menu) {
    menuAsk.press.move(event);
  }
};
const onPointerEnd = (): void => {
  menuAsk.press.end();
};

/** A card opens on a press, except the click that ends a long press (it belongs to the menu). */
function press(): void {
  if (props.still || props.closed) {
    return;
  }
  if (props.menu && menuAsk.press.consume()) {
    return;
  }
  emit('open', props.id);
}

/** What the button says: the running word, else the size. */
const caption = computed(() => props.word ?? props.size);
</script>

<template>
  <li
    class="c-catalog-card"
    :class="{
      'c-catalog-card_menu': menuOpen,
      'c-catalog-card_still': still,
      'c-catalog-card_closed': closed,
    }"
    :data-testid="`${testPrefix}-row-${id}`"
    @click="press"
    @contextmenu="onContextMenu"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerEnd"
    @pointercancel="onPointerEnd"
  >
    <c-hub-thumb
      class="c-catalog-card__thumb"
      size="card"
      :src="thumb"
      :fallback="ownerThumb"
      :icon="thumbIcon"
    />
    <div v-if="!still" class="c-catalog-card__head">
      <span class="c-catalog-card__name">
        <c-provider-logo
          v-if="provider !== undefined"
          :provider="provider"
          :data-testid="`${testPrefix}-provider`"
        />
        <span v-if="closed" class="c-catalog-card__plain">{{ name }}</span>
        <c-hub-name
          v-else
          :test-prefix="testPrefix"
          :id="id"
          :name="name"
          :title="title"
          :no-long-press="menu"
          @open="(key) => emit('open', key)"
        />
        <c-catalog-marks :marks="marks" :test-prefix="testPrefix" />
      </span>
      <c-catalog-stats
        v-if="stats !== undefined"
        class="c-catalog-card__stats"
        :stats="stats"
        :test-prefix="testPrefix"
      />
    </div>
    <c-divider v-if="!still" class="c-catalog-card__rule" />
    <c-catalog-facts class="c-catalog-card__facts" :test-prefix="testPrefix" :facts="facts">
      <c-catalog-stats
        v-if="still && phone && stats !== undefined"
        class="c-catalog-card__marks"
        :stats="stats"
        :test-prefix="testPrefix"
      />
    </c-catalog-facts>
    <span v-if="!still" class="c-catalog-card__slot" @click.stop>
      <slot name="trailing">
        <c-hub-action
          :test-prefix="testPrefix"
          :action="action"
          :label="label"
          :refused="refused"
          :locked="locked"
          :caption="caption"
          :running="word !== null"
          :hint="word === null ? undefined : hint"
          :no-long-press="menu"
          @download="emit('download', id)"
          @cancel="emit('cancel', id)"
        />
      </slot>
    </span>
  </li>
</template>

<style lang="sass" scoped>
// a card: room around it (12 px above and below the content), a full-width hairline above each card but the first, the name line over an inset hairline (12 px to the text above and below it),
// then the tags with the download at their end. Thumbnail · body · the button; the head and the rule span the body and what is right of it. The picture is as tall as the three rows: 20 + 25 + 32
.c-catalog-card
  display: grid
  grid-template-areas: "thumb head head" "thumb rule rule" "thumb facts slot"
  grid-template-columns: size(hub-card-thumb) minmax(0, 1fr) auto
  column-gap: space(3)
  align-items: center
  padding: space(3) space(4)
  list-style: none
  cursor: pointer
  +transition(background-color)
  +hover-layer

// the card a menu is open for stays lit, as the project rows' do
.c-catalog-card.c-catalog-card_menu
  background-color: var(--row-hover)

// the card of a model's page: a picture of the model, so no pointer and no hover fill. It has no box of its own: its picture and facts are items of
// the page's main block, which names the areas `thumb` and `facts` (`c-hub-detail`)
.c-catalog-card.c-catalog-card_still
  display: contents

// a card that opens nothing: no pointer and no hover fill, its name plain text
.c-catalog-card.c-catalog-card_closed
  cursor: default
  +still

.c-catalog-card__plain
  min-width: 0
  +text(value)
  +truncate

// the hairline between cards is the card's own top edge, so a hover tint and the line never fight over a node
.c-catalog-card:not(:first-child)
  +hairline(top)

.c-catalog-card__thumb
  grid-area: thumb
  align-self: center

.c-catalog-card__head
  display: flex
  grid-area: head
  align-items: center
  gap: space(3)
  min-width: 0

// the name row: the provider's logo, the name (`c-hub-name`, the card's one focus stop), its marks; it takes the room the stats leave
.c-catalog-card__name
  display: flex
  flex: 1 1 auto
  align-items: center
  gap: space(2)
  min-width: 0

// the stats stand at the first line's right end
.c-catalog-card__stats
  flex: none
  margin-left: auto

// the inset hairline: 12 px above and below it, to the lines' text
.c-catalog-card__rule
  grid-area: rule
  margin-block: space(3)

.c-catalog-card__facts
  grid-area: facts

// the button holds its 32 px height in every state: the button, «✓ size» or the caption take it in turn, and the card keeps one height
.c-catalog-card__slot
  display: flex
  grid-area: slot
  align-items: center
  justify-content: flex-end
  min-height: size(icon-btn)
  cursor: default

// a narrow section (a phone): the 56 px picture, the tags wrap, the button stays at their end and is a touch target
+container-below(panel, panel-narrow)
  .c-catalog-card .c-catalog-card__thumb
    width: size(hub-thumb)
    height: size(hub-thumb)
  .c-catalog-card
    column-gap: space(2)
    grid-template-columns: size(hub-thumb) minmax(0, 1fr) auto

// the counts (likes, downloads) leave the name the least room beside the thumbnail below about 480 px: they drop under it, so the name keeps its line and its marks
+container-below(panel, card-stack)
  .c-catalog-card__head
    display: grid
    grid-template-areas: "name" "counts"
    grid-template-columns: minmax(0, 1fr)
    gap: 0
  .c-catalog-card__name
    grid-area: name
  .c-catalog-card .c-catalog-card__stats
    display: contents
  .c-catalog-card__stats :deep(.c-catalog-stats__counts)
    grid-area: counts
    justify-self: end
    margin-top: space(1)
</style>
