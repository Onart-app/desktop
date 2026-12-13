<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, ref } from 'vue';

import { fitHint } from '../../lib/index.ts';
import CFitMark from '../c-fit-mark/index.vue';
import CHubAction from '../c-hub-action/index.vue';
import CHubWord from '../c-hub-word/index.vue';
import CIconButton from '../c-icon-button/index.vue';
import CTooltip from '../c-tooltip/index.vue';
import CSharedMark from '../c-shared-mark/index.vue';
import CHubMark from './c-hub-mark/index.vue';

import type { FitCard } from '../../lib/index.ts';
import type { FitTone } from '../c-fit-mark/fit-tone.ts';

/** One row of `c-hub-files`, already decided by the widget (the entity's wording stays out of `shared`). */
export interface HubFileRow {
  /** The row's key and what `download` / `cancel` emit; also the full path on hover. */
  path: string;
  /** What the row shows in place of the path (a quant label: «Q6_K»); the path when absent. */
  name?: string | undefined;
  /** The note after the size's left («не підходить», «42%»), or null. */
  word: string | null;
  /** The word's hover, one Ukrainian line. */
  hint: string | undefined;
  /** The size on disk («295MB»). */
  size: string;
  /** The trailing slot: a download icon, a cancel ×, the file-is-here mark (the check, the trash or the hand), or nothing. */
  action: 'download' | 'cancel' | 'installed' | null;
  /** The slot's accessible name and tooltip when it holds the check or the hand. */
  label: string;
  /** Why the download or stop button is refused on this device (the right «Моделі» is off); absent while it works. */
  refused?: string | undefined;
  /** The download is locked for want of a key that is not stored: the icon is a lock (`c-hub-action`). */
  locked?: true | undefined;
  /** The memory fit of the file: the bar before the name, its tooltip the fit's word (`unknown`, or absent for a file that is never run: no bar and no room for one). */
  fit?: FitTone | undefined;
  /** The figures of the card the fit mark's hover shows (`fitCard`): the file's need against the PC's memory; absent: the mark says its words. */
  card?: FitCard | undefined;
  /** What the file needs while it works («≈ 5,2GB»): the tag after the name (and the crown). */
  need?: string | undefined;
  /** The tag's tooltip: what the file takes and where it loads to («Займе ≈ 5,2GB VRAM», `fileNeedHint`). */
  needHint?: string | undefined;
  /** The studio's pick: the small filled crown follows the name, the name reads 600 and the row in the primary tone. */
  recommended?: boolean | undefined;
  /** The row's hover text when it is not the path (a model card's file: the full path of the file on disk). */
  title?: string | undefined;
  /** The row carries what the `controls` slot draws (a model card's variant menu and GPU / CPU switch): after the name. */
  controls?: boolean | undefined;
  /** The file is here because the user placed it: the `hand` icon follows the name (its tooltip «Покладено вручну»); the trailing slot never holds it. */
  placed?: boolean | undefined;
  /** The labels of the other installed models that need this file: the «спільний» mark follows the name (after the hand), its tooltip names every one of them. */
  usedBy?: readonly string[] | undefined;
  /** The file is here and this device is the PC: the slot holds the icon button `folder-eye` «Показати в теці» (`reveal`). */
  reveal?: boolean | undefined;
  /**
   * The file is here and may be deleted, whoever placed it: the slot holds the icon button `trash` «Видалити» (`remove`); `blocked` is the reason it
   * cannot work now («Завантажується»): the button reads in the tertiary tone, takes no press, and its tooltip adds the reason; `hint` is its tooltip
   * when the press does more than delete («Видалити · обраним стане Q4_K_M»).
   */
  remove?: { blocked: string | null; hint?: string | undefined } | undefined;
  /**
   * A model page's file row, a choice among the variants of a role: the variant's word fills a column of its own after the fit bar, the crown or the mark stands
   * right after it, and `size` or `word` stand in one column (`size` empty while a state word shows). The `path` tooltip lies on the name
   * and, where a phone drops the name, on the word.
   */
  variant?: string | undefined;
  /** The role loads this file: the row stands on the white accent with dark ink. */
  chosen?: boolean | undefined;
  /** A press on the row picks it (`pick`); a file the card cannot run, and every row on another device, takes none. */
  pickable?: boolean | undefined;
  /** The file is not here: the row reads at the tertiary ink. */
  dim?: boolean | undefined;
  /** A mark in the crown's slot that says why the file cannot be picked (`flag`'s words on hover). */
  flag?: string | undefined;
  /** The slot holds a `copy` icon for the path of a damaged copy (`copy`). */
  copy?: boolean | undefined;
}

/**
 * `<c-hub-files test-prefix="lora" :files="rows" @download="path" @cancel="path" @remove="path" />` — the files of a hub card, one 40 px line a file:
 * `[bar] name [crown] [≈ need] [controls]` at the left and `[size ⬇]` at the right (`c-hub-action` `reveal`: a download not started rests as its size alone, with no room for the icon: it slides in after the size under the pointer or the focus on the row and is always there on touch; a running word with its × stays) (a packed flex line; the slack between the groups
 * takes whatever appears or grows, and a text that changes takes its real width). The bar is the memory fit (`c-fit-mark`: the speed icon in its tone, its word on hover); the crown (`recommended`,
 * «Рекомендований» on hover) follows the name of the studio's pick, which reads 600; the memory the file needs is a tag on the control fill whose tooltip says where it
 * loads (`needHint`); the size says on hover that it is the space on disk. The act
 * is the trailing control: a download icon, a × while it runs, and for a file that is here the
 * `folder-eye` «Показати в теці» (`reveal`) and the trash «Видалити» (`remove`; the tertiary tone with a reason while it is blocked), or the white
 * check. After the name stand the `hand` of a file placed by hand (`placed`) and the shared mark (`c-shared-mark`) of a file other models need (`usedBy`). A row with a `variant` is a model page's choice (see `HubFileRow`): the list is a grid whose columns line up across the rows and a press on a row emits `pick`. On a phone the controls of a row take a line of their own under it. Test ids: `<test-prefix>-files`, `-file-<path>`, `-file-word`,
 * `-file-installed`, `-file-placed`, `-file-shared`, `-file-download`, `-file-cancel`, `-file-reveal`, `-file-delete`, `-file-copy`, `-file-variant`, `-file-crown`, `-file-fit`, `-file-need`, `-file-size`.
 */
const props = defineProps<{ testPrefix: string; files: readonly HubFileRow[] }>();
const emit = defineEmits<{
  download: [path: string];
  cancel: [path: string];
  remove: [path: string];
  reveal: [path: string];
  pick: [path: string];
  copy: [path: string];
}>();
defineSlots<{ controls?: (props: { row: HubFileRow }) => unknown }>();

/** Why a chosen row's fill passes the list's inset, for the edge measure. */
const CHOSEN_EDGE = "a chosen row's fill hangs out by the inset so its words stay on the line";

/** The list is a choice among variants: its rows line up in columns. */
const picker = computed(() => props.files.some((row) => row.variant !== undefined));

/** A press (or Enter, Space) on a row that can be picked; a button inside the row acts for itself. */
function press(row: HubFileRow, event: Event): void {
  if (row.pickable !== true || (event.target as Element).closest('button, a') !== null) {
    return;
  }
  emit('pick', row.path);
}

/** Whether the row reads at the bright ink: a file that is here (a choice's row), or the studio's pick / a present file (a plain list's). */
const lit = (row: HubFileRow): boolean =>
  row.variant === undefined
    ? row.recommended === true || row.action === 'installed'
    : row.dim !== true;

/**
 * The end of a row that keeps its size and its own slot: a file that is here and shows in its folder (the folder-eye) or may be deleted (the trash), and a damaged copy (its path to copy). Any other row ends in the download button, whose caption is the size.
 */
const plainEnd = (row: HubFileRow): boolean =>
  (row.action === 'installed' && (row.reveal === true || row.remove !== undefined)) ||
  row.copy === true;

/** Whether the hand follows the name: the file is here and he placed it. */
const handShown = (row: HubFileRow): boolean => row.placed === true && row.action === 'installed';

/** Whether the row draws the fit bar: only with a reading; a row without one takes no room for it, so its name starts at the row's edge. */
const showBar = (row: HubFileRow): boolean => row.fit !== undefined && row.fit !== 'unknown';

/** The elements the tooltips hang on, by the row's key and the part's name. */
const targets = ref<Record<string, HTMLElement | null>>({});
const keep = (key: string) => (el: unknown) => {
  targets.value[key] = el as HTMLElement | null;
};
</script>

<template>
  <ul
    class="c-hub-files"
    :class="{ 'c-hub-files_picker': picker }"
    :role="picker && files.some((row) => row.pickable === true) ? 'radiogroup' : undefined"
    :data-testid="`${testPrefix}-files`"
  >
    <li
      v-for="row in files"
      :key="row.path"
      class="c-hub-files__file"
      :class="{
        'c-hub-files__file_lit': lit(row),
        'c-hub-files__file_controls': row.controls === true,
        'c-hub-files__file_chosen': row.chosen === true,
        'c-hub-files__file_pick': row.pickable === true,
      }"
      :role="row.pickable === true ? 'radio' : undefined"
      :aria-checked="row.pickable === true ? row.chosen === true : undefined"
      :tabindex="row.pickable === true ? 0 : undefined"
      :data-testid="`${testPrefix}-file-${row.path}`"
      :data-row-free="
        row.fit !== undefined && row.need !== undefined
          ? 'the fit bar is one text line tall, the memory tag a line and a half; both stand on the row axis'
          : undefined
      "
      :data-edge-free="row.chosen === true ? CHOSEN_EDGE : undefined"
      @click="press(row, $event)"
      @keydown.self.enter.space.prevent="press(row, $event)"
    >
      <c-fit-mark
        v-if="showBar(row)"
        class="c-hub-files__bar"
        :tone="row.fit ?? 'unknown'"
        :hint="fitHint(row.fit ?? 'unknown')"
        :card="row.card"
        :data-testid="`${testPrefix}-file-fit`"
      />
      <span v-if="row.variant !== undefined" class="c-hub-files__head">
        <span
          :ref="keep(`${row.path}|variant`)"
          class="c-hub-files__variant"
          :data-testid="`${testPrefix}-file-variant`"
          >{{ row.variant
          }}<c-tooltip
            :target="targets[`${row.path}|variant`] ?? null"
            :text="row.title ?? row.path"
        /></span>
        <c-hub-mark
          v-if="row.recommended === true"
          class="c-hub-files__crown"
          icon="recommended-file-filled"
          :label="w().web.shared.lib.hubWords.recommendedFile"
          :data-testid="`${testPrefix}-file-crown`"
        />
        <c-hub-mark
          v-else-if="row.flag !== undefined"
          class="c-hub-files__flag"
          icon="alert"
          :label="row.flag"
          :data-testid="`${testPrefix}-file-flag`"
        />
      </span>
      <span class="c-hub-files__title">
        <span
          :ref="keep(`${row.path}|name`)"
          class="c-hub-files__name"
          :class="{
            'c-hub-files__name_lead': row.recommended === true && row.variant === undefined,
          }"
          >{{ row.name ?? row.path
          }}<c-tooltip :target="targets[`${row.path}|name`] ?? null" :text="row.title ?? row.path"
        /></span>
        <c-hub-mark
          v-if="handShown(row)"
          class="c-hub-files__hand"
          icon="hand"
          :label="w().web.shared.lib.hubWords.handTag"
          :data-testid="`${testPrefix}-file-placed`"
        />
        <c-shared-mark
          v-if="row.usedBy !== undefined && row.usedBy.length > 0"
          :holders="row.usedBy"
          :data-testid="`${testPrefix}-file-shared`"
        />
        <c-hub-mark
          v-if="row.recommended === true && row.variant === undefined"
          class="c-hub-files__crown"
          icon="recommended-file-filled"
          :label="w().web.shared.lib.hubWords.recommendedFile"
          :data-testid="`${testPrefix}-file-crown`"
        />
      </span>
      <span
        v-if="row.need !== undefined"
        :ref="keep(`${row.path}|need`)"
        class="c-hub-files__need"
        :role="row.needHint !== undefined ? 'img' : undefined"
        :aria-label="row.needHint"
        :data-testid="`${testPrefix}-file-need`"
      >
        {{ row.need }}
        <c-tooltip
          v-if="row.needHint !== undefined"
          :target="targets[`${row.path}|need`] ?? null"
          :text="row.needHint"
        />
      </span>
      <span v-if="row.controls === true" class="c-hub-files__controls">
        <slot name="controls" :row="row" />
      </span>
      <span class="c-hub-files__end">
        <c-hub-action
          v-if="!plainEnd(row)"
          class="c-hub-files__act"
          :class="{ 'c-hub-files__act_cells': picker && row.action !== 'cancel' }"
          :test-prefix="`${testPrefix}-file`"
          :action="row.action"
          :label="row.label"
          :refused="row.refused"
          :locked="row.locked"
          :caption="row.word ?? row.size"
          :running="row.word !== null"
          reveal
          :hint="row.word === null ? undefined : row.hint"
          @download="emit('download', row.path)"
          @cancel="emit('cancel', row.path)"
        />
        <template v-else>
          <c-hub-word
            class="c-hub-files__word"
            :word="row.word"
            :hint="row.hint"
            :data-testid="`${testPrefix}-file-word`"
          />
          <span
            :ref="keep(`${row.path}|size`)"
            class="c-hub-files__size"
            :data-testid="`${testPrefix}-file-size`"
            >{{ row.size
            }}<c-tooltip
              :target="targets[`${row.path}|size`] ?? null"
              :text="w().web.shared.lib.hubWords.diskSizeHint"
          /></span>
          <span class="c-hub-files__slot">
            <c-icon-button
              v-if="row.reveal === true && row.action === 'installed'"
              icon="folder-eye"
              :label="w().web.shared.lib.hubWords.revealFile"
              :data-testid="`${testPrefix}-file-reveal`"
              @click="emit('reveal', row.path)"
            />
            <c-icon-button
              v-if="row.remove !== undefined && row.action === 'installed'"
              class="c-hub-files__remove"
              icon="trash"
              :label="w().common.delete"
              :hint="row.remove.hint"
              :reason="row.remove.blocked ?? undefined"
              :data-testid="`${testPrefix}-file-delete`"
              @click="emit('remove', row.path)"
            />
            <c-icon-button
              v-else-if="row.copy === true"
              icon="copy"
              :label="w().common.copyPath"
              :data-testid="`${testPrefix}-file-copy`"
              @click="emit('copy', row.path)"
            />
          </span>
        </template>
      </span>
    </li>
  </ul>
</template>

<style lang="sass" scoped>
.c-hub-files
  display: flex
  flex-direction: column
  margin: 0
  padding: space(1) 0
  list-style: none

// one flex line: the left group (bar, name and crown, tag, controls) and the right one (word, size, act), one gap between items, no item
// of a fixed width; the slack between the groups absorbs a word that appears
.c-hub-files__file
  display: flex
  align-items: center
  gap: space(2)
  min-height: size(control-lg)
  padding: 0 space(4)
  +text(label, 2)

.c-hub-files__file_lit
  +tone(1)

// the name and the crown after it, a small gap apart; the name gives way at the row's edge
.c-hub-files__title
  display: flex
  flex: 0 1 auto
  align-items: center
  gap: space(1)
  min-width: 0

// the studio's pick: the small filled crown (16 px)
.c-hub-files__crown
  display: inline-flex
  flex: none
  +tone(1, icon)
  :deep(.c-icon)
    width: size(icon-sm)
    height: size(icon-sm)

// the full path is on hover; the studio's pick reads 600
.c-hub-files__name
  min-width: 0
  +truncate

.c-hub-files__name_lead
  font-weight: fw(semibold)

.c-hub-files__controls
  display: flex
  flex: none
  align-items: center
  gap: space(2)

// the memory the file needs: a tag on the control fill (the chip look)
.c-hub-files__need
  display: inline-flex
  flex: none
  align-items: center
  padding: space(0.5) space(2)
  background: var(--control)
  +squircle(sm)
  font-variant-numeric: tabular-nums
  white-space: nowrap
  +text(label, 3)

.c-hub-files__end
  display: flex
  flex: none
  align-items: center
  gap: space(2)
  margin-inline-start: auto

// a download not yet started rests as its size alone; the pointer on the row, or the focus in it, slides the icon in after it
.c-hub-files__file
  +can-hover
    &:hover,
    &:focus-within
      .c-hub-files__act :deep(.c-hub-action__get)
        width: size(icon-btn)
        margin-inline-start: space(2)
        opacity: 1
        pointer-events: auto
      // in a choice's grid the icon takes the slot's column whole, so it keeps no gap of its own
      .c-hub-files__act_cells :deep(.c-hub-action__get)
        margin-inline-start: 0

.c-hub-files__word
  +text(label, 2)

.c-hub-files__size
  font-variant-numeric: tabular-nums
  white-space: nowrap
  +text(label, 3)

// the end of a file that is here: its controls (the folder-eye, the trash) in 32 px boxes
.c-hub-files__slot
  display: flex
  flex: none
  align-items: center
  justify-content: flex-end
  min-width: size(icon-btn)
  height: size(icon-btn)

// the hand after the name: a small icon, a gap apart from it
.c-hub-files__hand
  display: inline-flex
  flex: none
  +tone(2, icon)
  :deep(.c-icon)
    width: size(icon-sm)
    height: size(icon-sm)

// the trash stands at rest (the block says the file is here); under the pointer it reads as what it does: the white icon on the danger backing (the accent, not the
// icon tokens: the chosen white row turns those dark)
.c-hub-files__remove:not([aria-disabled='true'])
  +can-hover
    &:hover
      background: signal(danger, backing)
      color: accent()
  &:focus-visible,
  &:active
    background: signal(danger, backing)
    color: accent()

// a model page's choice: one grid for the list, every row a subgrid of it, so the variant words, the names and the sizes line up whatever they hold.
// Columns: fit bar (no width where no row has one), the head (the variant word and, right after it, the crown or the mark), the memory tag, name, size
// or state word, the 32 px slot. The gap after a cell is the cell's own margin, so a column no row fills takes no room. A row is the choice: the chosen
// one stands on the surface lifted once, a pickable one lifts under the pointer
.c-hub-files_picker
  display: grid
  +hub-picker-columns
  padding-inline: space(2)

.c-hub-files_picker .c-hub-files__file
  display: grid
  grid-column: 1 / -1
  grid-template-columns: subgrid
  gap: 0
  padding-inline: space(2)
  +squircle(sm)
  +tone(3)

.c-hub-files_picker .c-hub-files__file_lit
  +tone(1)

// the chosen row is the studio's inverted pair, as the primary button: the accent's white with dark ink, so every ink inside it (the words, the icons, the
// crown) takes the dark one and a control on it lifts by a dark layer; its controls lift from the pressed layer, so they stay seen
.c-hub-files_picker .c-hub-files__file_chosen
  background: accent()
  --color-text-1: #{on-light()}
  --color-text-2: #{on-light()}
  --color-text-3: #{on-light()}
  --color-icon-1: #{on-light()}
  --color-icon-2: #{on-light()}
  --color-icon-3: #{on-light()}
  --row-hover: #{state-dark(hover)}
  --row-pressed: #{state-dark(pressed)}
  // the fills of a control on it (the state chips with their ✕, the need tag) are dark layers on the white, lifting a step under the pointer and the press
  --control: #{state-dark(hover)}
  --control-hover: #{state-dark(pressed)}
  --control-pressed: #{state-dark(drag)}
  .c-hub-files__controls,
  .c-hub-files__end
    --row-hover: var(--row-pressed)

.c-hub-files_picker .c-hub-files__file_pick
  cursor: pointer
  &:not(.c-hub-files__file_chosen)
    +hover-layer
  &:focus-visible
    +focus-ring(true)

.c-hub-files_picker .c-hub-files__bar
  grid-column: 1
  margin-inline-end: space(2)

// the variant word and its mark are one fact: 4 px apart
.c-hub-files_picker .c-hub-files__head
  grid-column: 2
  display: flex
  align-items: center
  gap: space(1)
  margin-inline-end: space(2)

.c-hub-files_picker .c-hub-files__variant
  white-space: nowrap
  font-variant-numeric: tabular-nums

.c-hub-files_picker .c-hub-files__flag
  display: inline-flex
  +tone(3, icon)
  :deep(.c-icon)
    width: size(icon-sm)
    height: size(icon-sm)

// the memory tag right after the head, in a column of its own so the tags line up and the names after them too
.c-hub-files_picker .c-hub-files__need
  grid-column: 3
  grid-row: 1
  justify-self: start
  margin-inline-end: space(2)

.c-hub-files_picker .c-hub-files__title
  grid-column: 4
  grid-row: 1
  margin-inline-end: space(2)

// the end group stops being a box: its word and size share one column (the size is empty while a state word shows), the slot is the last
.c-hub-files_picker .c-hub-files__end
  display: contents

.c-hub-files_picker .c-hub-files__word,
.c-hub-files_picker .c-hub-files__size
  grid-column: 5
  grid-row: 1
  justify-self: end
  margin-inline-end: space(2)
  +tone(2)

.c-hub-files_picker .c-hub-files__file:not(.c-hub-files__file_lit)
  .c-hub-files__word,
  .c-hub-files__size
    +tone(3)

.c-hub-files_picker .c-hub-files__slot
  grid-column: 6
  grid-row: 1
  justify-self: end

// the act takes the size column and the slot's together (a running word with its ×, one filled button, stands at the end of both)
.c-hub-files_picker .c-hub-files__act
  grid-column: 5 / 7
  grid-row: 1
  justify-self: end

// a file not yet here rests as its size, which stands in the size column like the size of a file that is here; the install icon slides into the slot's column
// under the pointer or the focus (always there on touch), so the sizes never move and the slot keeps the width of one button
.c-hub-files_picker .c-hub-files__act_cells
  display: grid
  grid-template-columns: subgrid
  justify-self: stretch
  gap: 0
  padding-inline: 0
  :deep(.c-hub-action__caption)
    grid-column: 1
    justify-self: end
    margin-inline-end: space(2)
  :deep(.c-hub-action__get)
    grid-column: 2
    justify-self: end
    margin-inline-start: 0

// a narrow section (a phone): still one line, the name gives way; the controls of a diffusion row take a line of their own under it
+container-below(panel, panel-narrow)
  .c-hub-files__file_controls
    flex-wrap: wrap
    row-gap: 0
    padding-block: space(1)
  .c-hub-files__controls
    flex-basis: 100%
    order: 1
    padding-bottom: space(1)
  // a choice's rows: 48 px, the name leaves (its path is the variant word's long press), the tags after it stay, and the rest keeps its columns
  .c-hub-files_picker .c-hub-files__file
    min-height: size(control-xl)
  .c-hub-files_picker .c-hub-files__name
    display: none
</style>
