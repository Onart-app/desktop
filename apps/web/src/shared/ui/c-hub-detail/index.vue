<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, onMounted, onUpdated, ref, useSlots, watch } from 'vue';

import {
  isFreeEscape,
  KEY_URLS,
  KEY_WORDS,
  PHONE_QUERY,
  useInnerEscape,
  useMediaQuery,
  useSettingsLayer,
} from '../../lib/index.ts';

import CButton from '../c-button/index.vue';
import CDivider from '../c-divider/index.vue';
import CEmptyState from '../c-empty-state/index.vue';
import CHubFacts from '../c-hub-facts/index.vue';
import CHubHead from '../c-hub-head/index.vue';
import CHubInstalled from '../c-hub-installed/index.vue';
import CHubPictures from '../c-hub-pictures/index.vue';
import CHubReadme from '../c-hub-readme/index.vue';
import CHubWait from '../c-hub-wait/index.vue';
import CIcon from '../icons/c-icon/index.vue';
import CTooltip from '../c-tooltip/index.vue';

import type { DetailFacts, StatusRowView } from '../../lib/index.ts';
import type { CatalogStats, HeadMark } from '../c-catalog-card/catalog-card-types.ts';
import type { IconName } from '../icons/registry.ts';
import type { Doc, Provider, SourceKeyName } from '@onart/contracts';

/**
 * `<c-hub-detail test-prefix="llm" repo="owner/name" :title :url :stats :pending :gap :icon :facts :refusal :images :description :row :placed @back>…</c-hub-detail>` —
 * one Hugging Face repo in full, the frame of every catalog's model page, replacing the list in the section's body. The page reads in this order:
 * the main block (`+page-block`, opening the page: a step under the section's head) on the raised surface, with the page's content inset inside it: a grid whose picture spans its rows (the `card` slot: the card its catalog's list draws, `still`, with no box of its own,
 * so its picture and facts row are items of this grid); row 1 is the head row (`c-hub-head`: ← «Назад» on its fill, the name with its `marks` right after it, at the right the `stats` and «Відкрити сторінку»), under it a hairline (the grid's own row), then the facts row (packed: every tag an icon and its word, what the page says below left out); the rows together are as tall as the picture;
 * without a card the facts line `c-hub-facts`. Then, while the answer is awaited, the running bar under a short line (`c-hub-wait`, centred in the page) or, with nothing cached, the empty state (`gap`: its words, and whether it is the network's, `wifi-off`; else `icon`), the picture strip when the card has pictures (`c-hub-pictures`, on the settings sub-page too, so nothing above the toggle moves), the status line only when the answer is not
 * fresh, a refusal as one fact line, «Опис» (`c-hub-readme`: the description as a document, cut at 4 lines, ending with «Читати повністю», and «Згорнути» once opened), the status row of the model under a full-width hairline (`row`, `c-hub-installed`:«Не встановлено … Встановити»,
 * «Завантаження … Скасувати», ✓ «Встановлено» with the `placed` icon, the toggle «Налаштувати» and «Відкрити теку … Видалити», in every state at one place), what the catalog adds in the default slot (its file groups,
 * `c-hub-section`); the page ends with the licence row under a full-width hairline, on the settings sub-page too
 * (`facts.license`: at the left what it allows (`meaning`), at the right its name, with `external-link` as one link to the licence's page when it has one; a repo with no licence says «Ліцензії немає» at the left and nothing at the right; a page with no repo behind it, no `url` and no licence, draws none).
 * The `settings` slot is the model's settings sub-page: while the model is installed the status row carries the toggle «Налаштувати», and a press replaces the file groups with the slot (the toggle stands pressed; the description
 * stays, so nothing above the toggle moves); the toggle, «Назад» and Esc leave it (a press of «Назад» on the sub-page returns to the model's page, not to the list), and a model that stops being
 * installed closes it; `openSettings` opens the page on it as soon as it can be. On the phone the settings bar has the «Назад» (it steps back as Esc does, through the same chain), so the block draws none and the stats stand in the facts row. Focus goes to ← on open
 * (to the page on the phone); the card is `tabindex="-1"`, so a press on its text keeps the keys in the section. The widget reads its query and its entity's words and gives the result in props.
An answer whose download needs a key or token that is not stored (`needsKey`) draws one short row after the status row: what is needed, the link where one is made and, on the PC (`canAddKey`), «Додати ключ», which emits `addKey`. Test ids: `<test-prefix>-key-row`, `-key-make`, `-key-add`, `<test-prefix>-detail`, `-detail-loading`, `-detail-license`, `-detail-license-link`, `-refusal`, `-readme`, `-readme-more` and the head's, the status row's and the facts'.
 */
const props = defineProps<{
  testPrefix: string;
  /** The repo's id: the card's `data-repo`. */
  repo: string;
  /** The repo's name, or its id while the answer is awaited. */
  title: string;
  /** The repo's page; none until the answer. */
  url: string | undefined;
  /** The likes, downloads and memory mark beside the name in the head row; none leaves them out. */
  stats?: CatalogStats | undefined;
  /** Where the model's list comes from: its logo stands before the name in the head row; none leaves it out. */
  provider?: Provider | undefined;
  /** The icons right after the name (the crown of a model the studio advises, the seal of a verified author), each with its tooltip. */
  marks?: readonly HeadMark[] | undefined;
  /** The answer is awaited. */
  pending: boolean;
  /** Why there is nothing to show (nothing cached), or null. */
  gap: { text: string; network: boolean } | null;
  /** The catalog's icon of an empty card. */
  icon: IconName;
  /** The facts line; null while the answer is awaited or absent. */
  facts: DetailFacts | null;
  /** The last refusal of a download, as one fact line; null at rest. */
  refusal: string | null;
  images: readonly {
    thumb: string;
    prompt?: string | undefined;
    before?: { thumb: string } | undefined;
  }[];
  /** The description as a normalized document; an empty one leaves «Опис» out. */
  description: Doc;
  /** The status row of the repo (`statusRow`): in every state; none while the answer is awaited. */
  row?: StatusRowView | null | undefined;
  /** The call behind «Встановити» is on its way: the button waits and takes no second press. */
  busy?: boolean | undefined;
  /** The model is a file the user placed by hand: the status row says it with an icon. */
  placed?: boolean | undefined;
  /** The key or token its download needs and the user has not stored: one row by the download says so, with the link where one is made and, on the PC, the button that opens the keys page at its cell. */
  needsKey?: SourceKeyName | undefined;
  /** The device may store a key (the PC): the row has «Додати ключ»; another device sees only the link. */
  canAddKey?: boolean | undefined;
  /** The page opens on the settings sub-page as soon as the model is installed and has settings (a menu's «Параметри»). */
  openSettings?: boolean | undefined;
}>();
const emit = defineEmits<{
  back: [];
  install: [];
  cancel: [];
  remove: [];
  folder: [];
  addKey: [key: SourceKeyName];
}>();
defineSlots<{ default?: () => unknown; card?: () => unknown; settings?: () => unknown }>();

/** What the page's wait says over its bar. */
const WAIT = computed(() => w().web.shared.ui.hub.waitDetail);

const root = ref<HTMLElement | null>(null);
const licenseLink = ref<HTMLElement | null>(null);
const slots = useSlots();
/** The settings bar has the phone's «Назад» and the card's facts row has the stats. */
const phone = useMediaQuery(PHONE_QUERY);
/** The facts line: only without a card (the card's own facts row is its picture's neighbour). */
const line = computed(() => {
  const facts = slots.card === undefined ? props.facts : null;
  return facts !== null && (facts.parts.length > 0 || facts.release !== undefined) ? facts : null;
});
/** The main block has the card's picture: its grid has the picture's column. */
const hasCard = (): boolean =>
  slots.card !== undefined && !props.pending && props.gap === null && props.facts !== null;
const gapIcon = computed<IconName>(() => (props.gap?.network === true ? 'wifi-off' : props.icon));

// the settings sub-page: open while the toggle stands pressed; it exists only while the model is installed
const configuring = ref(false);
/** The catalog gave the page settings (read at each render: the slot comes and goes with the catalog's data). */
const hasSettings = (): boolean => slots.settings !== undefined;
const installed = computed(() => props.row?.state === 'installed');
// an absent model with nothing to press (another device: no install, no delete) and nothing to say (no failure word) draws no row: the card keeps the size
const shownRow = computed(() => {
  const row = props.row;
  if (row === undefined || row === null) {
    return null;
  }
  return row.state === 'absent' && !row.install && !row.remove && row.word === null ? null : row;
});
watch(installed, (now) => {
  if (!now) {
    configuring.value = false;
  }
});
const layer = useSettingsLayer();
let wanted = props.openSettings === true;

/** The page asked to open on its settings: it does so once the model is installed and the catalog has settings to show. */
function openWanted(): void {
  if (wanted && installed.value && hasSettings()) {
    wanted = false;
    configuring.value = true;
  }
}
onMounted(openWanted);
onUpdated(openWanted);

/** Leaves the sub-page, with the focus on the toggle that opened it. */
function leaveSettings(): void {
  configuring.value = false;
  void nextTick(() => {
    root.value
      ?.querySelector<HTMLElement>(`[data-testid="${props.testPrefix}-configure"]`)
      ?.focus();
  });
}

/** The toggle «Налаштувати»: opens the sub-page, or leaves it. */
function toggleSettings(): void {
  if (configuring.value) {
    leaveSettings();
  } else {
    configuring.value = true;
  }
}

/** «Назад» leaves the sub-page first, then the model's page. */
function back(): void {
  if (configuring.value) {
    leaveSettings();
  } else {
    emit('back');
  }
}

// Esc leaves the sub-page before the page (a picture viewer in the page's layer holds it before both)
useInnerEscape((event) => {
  if (configuring.value && !layer.open.value && isFreeEscape(event)) {
    event.preventDefault();
    leaveSettings();
    return true;
  }
  return false;
});

// focus goes to ← when the card opens
onMounted(() => {
  (
    root.value?.querySelector<HTMLElement>(`[data-${props.testPrefix}-back]`) ?? root.value
  )?.focus();
});
</script>

<template>
  <section
    ref="root"
    class="c-hub-detail"
    tabindex="-1"
    :data-testid="`${testPrefix}-detail`"
    :data-repo="repo"
    :data-settings="configuring ? '' : undefined"
  >
    <div class="c-hub-detail__main" :class="{ 'c-hub-detail__main_card': hasCard() }">
      <c-hub-head
        class="c-hub-detail__head"
        :test-prefix="testPrefix"
        :title="title"
        :url="url"
        :stats="phone ? undefined : stats"
        :marks="marks"
        :provider="provider"
        :phone="phone"
        @back="back"
      />
      <template v-if="!pending && gap === null && facts !== null">
        <c-divider v-if="$slots.card" class="c-hub-detail__rule" />
        <ul v-if="$slots.card" class="c-hub-detail__card">
          <slot name="card" />
        </ul>
        <c-hub-facts
          v-if="line !== null"
          class="c-hub-detail__facts"
          :test-prefix="testPrefix"
          :parts="line.parts"
          :marks="line.marks"
          :release="line.release"
          :license="line.license"
        />
      </template>
    </div>
    <c-hub-wait v-if="pending" :text="WAIT" :data-testid="`${testPrefix}-detail-loading`" />
    <c-empty-state
      v-else-if="gap !== null"
      :icon="gapIcon"
      :text="gap.text"
      :data-testid="`${testPrefix}-empty`"
    />
    <template v-else-if="facts !== null">
      <template v-if="images.length > 0">
        <c-hub-pictures :images="images" :title="title" />
        <c-divider />
      </template>
      <p
        v-if="refusal !== null"
        class="c-hub-detail__refusal"
        role="alert"
        :data-testid="`${testPrefix}-refusal`"
      >
        {{ refusal }}
      </p>
      <c-hub-readme v-if="description.length > 0" :test-prefix="testPrefix" :doc="description" />
      <c-divider v-if="shownRow !== null" />
      <c-hub-installed
        v-if="shownRow !== null"
        :test-prefix="testPrefix"
        :row="shownRow"
        :busy="busy"
        :placed="placed"
        :configurable="hasSettings()"
        :configuring="configuring"
        @install="emit('install')"
        @cancel="emit('cancel')"
        @folder="emit('folder')"
        @remove="emit('remove')"
        @configure="toggleSettings"
      />
      <div
        v-if="needsKey !== undefined"
        class="c-hub-detail__key"
        :data-testid="`${testPrefix}-key-row`"
      >
        <span class="c-hub-detail__key-need">{{ KEY_WORDS[needsKey].need }}</span>
        <a
          class="c-hub-detail__key-make"
          :href="KEY_URLS[needsKey]"
          target="_blank"
          rel="noopener noreferrer"
          :data-testid="`${testPrefix}-key-make`"
        >
          {{ KEY_WORDS[needsKey].make }}
          <c-icon class="c-hub-detail__license-icon" name="external-link" />
        </a>
        <c-button
          v-if="canAddKey === true"
          compact
          :data-testid="`${testPrefix}-key-add`"
          @click="emit('addKey', needsKey)"
        >
          {{ KEY_WORDS[needsKey].add }}
        </c-button>
      </div>
      <slot v-if="configuring" name="settings" />
      <slot v-else />
      <template v-if="facts.license !== null || url !== undefined">
        <c-divider class="c-hub-detail__license-rule" />
        <div class="c-hub-detail__license" :data-testid="`${testPrefix}-detail-license`">
          <span class="c-hub-detail__meaning">{{
            facts.license?.meaning ?? w().web.shared.lib.hubWords.noLicense
          }}</span>
          <a
            v-if="facts.license?.href"
            ref="licenseLink"
            class="c-hub-detail__license-link"
            :href="facts.license.href"
            target="_blank"
            rel="noopener noreferrer"
            :data-testid="`${testPrefix}-detail-license-link`"
          >
            {{ facts.license.name }}
            <c-icon class="c-hub-detail__license-icon" name="external-link" />
            <c-tooltip :target="licenseLink" :text="w().web.shared.lib.hubWords.readLicense" />
          </a>
          <span v-else-if="facts.license" class="c-hub-detail__license-name">{{
            facts.license.name
          }}</span>
        </div>
      </template>
    </template>
  </section>
</template>

<style lang="sass" scoped>
.c-hub-detail
  display: flex
  flex-direction: column
  padding-bottom: space(2)
  outline: none
  &:focus-visible
    outline: none

// the main block on the raised surface, the page's full width, the page's content inset inside it (what stands on it wears its fill from this context: ← has it at rest). The grid: the picture spans the rows,
// row 1 is the head row, under it the facts row, and nothing else (the licence, the size and the counts are the page's own rows); the card's items (`c-catalog-card` `still`) take their areas by name
.c-hub-detail__main
  display: grid
  grid-template-areas: "head" "facts"
  grid-template-columns: minmax(0, 1fr)
  row-gap: space(1)
  align-items: start
  +page-block($opens: true)
  padding-block: space(3)
  padding-inline: space(4)

.c-hub-detail__main_card
  grid-template-areas: "thumb . ." "thumb head head" "thumb rule rule" "thumb facts facts" "thumb . ."
  grid-template-columns: size(hub-card-thumb) minmax(0, 1fr) auto
  // the rows between two flexible ones stand centred on the picture's height (a picture that spans auto rows would stretch them)
  grid-template-rows: 1fr auto auto auto 1fr
  column-gap: space(3)
  row-gap: 0

.c-hub-detail__head
  grid-area: head

.c-hub-detail__facts
  grid-area: facts

// the hairline between the head row and the facts: 12 px to the text on each side
.c-hub-detail__rule
  grid-area: rule
  margin-block: space(3)

.c-hub-detail__card
  display: contents
  margin: 0
  padding: 0
  list-style: none

// a narrow section (a phone): the picture is the 56 px one, as the card's, and it shares the head's first line with the name; the hairline
// runs the content's width under them and the facts stand under it on the block's left line, a wrapped line of them starting where the picture does
+container-below(panel, panel-narrow)
  .c-hub-detail__main_card
    grid-template-areas: "thumb head head" "rule rule rule" "facts facts facts"
    grid-template-columns: size(hub-thumb) minmax(0, 1fr) auto
    grid-template-rows: auto auto auto
    column-gap: space(2)
  .c-hub-detail__head
    align-self: center

// the page's last row, under a full-width hairline: what the licence allows at the left, its name and the page's icon at the right
.c-hub-detail__license-rule
  margin-top: space(4)

.c-hub-detail__license
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  padding: space(3) space(4) space(1)
  +text(label, 3)

.c-hub-detail__meaning
  min-width: 0

// a narrow section: what the licence allows takes its line and the link starts the next one, never squeezing the words into the room it leaves
+container-below(panel, panel-narrow)
  .c-hub-detail__license
    flex-wrap: wrap
    row-gap: space(1)

// the name and the icon are one link in the secondary tone, the primary one under the pointer
.c-hub-detail__license-link
  display: inline-flex
  flex: none
  align-items: center
  gap: space(1)
  +tone(2)
  +can-hover
    &:hover
      +tone(1)

.c-hub-detail__license-icon
  width: size(icon-sm)
  height: size(icon-sm)
  +tone(2, icon)

.c-hub-detail__license-name
  flex: none
  +tone(2)

// the row of a download that needs a key: what is needed, the link where one is made, the button that adds it; it wraps on a narrow page
.c-hub-detail__key
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(1) space(3)
  padding: space(3) space(4) 0
  +text(label, 2)

.c-hub-detail__key-need
  min-width: 0

.c-hub-detail__key-make
  display: inline-flex
  align-items: center
  min-height: size(icon-btn)
  gap: space(1)
  +tone(2)
  +can-hover
    &:hover
      +tone(1)

.c-hub-detail__key :deep(.c-button)
  flex: none
  margin-inline-start: auto
  white-space: nowrap

// a refusal reads a tone up from the facts
.c-hub-detail__refusal
  margin: 0
  padding: space(3) space(4) 0
  +text(label, 2)
</style>
