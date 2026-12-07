<script setup lang="ts">
import { WORKSPACE_COLORS, WORKSPACE_NAME_MAX } from '@onart/contracts';
import { computed, nextTick, ref, watch } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { arrowOf, hasCommandKey } from '../../../shared/lib/index.ts';
import {
  CColorTile,
  CDivider,
  CField,
  CHubEmpty,
  CIcon,
  CIconButton,
  CNameField,
  CNoteLine,
  CPathButtons,
  CPopover,
  CProgress,
  CTooltip,
} from '../../../shared/ui/index.ts';
import { useLookIcons } from '../look-icons.ts';
import { lookMove } from '../look-keys.ts';
import { placeRowView } from '../look-place.ts';
import {
  DEFAULT_WORKSPACE_COLOR,
  DEFAULT_WORKSPACE_ICON,
  workspaceColorWords,
  workspaceIconName,
  workspaceIconWord,
} from '../look.ts';

import type { WorkspaceColor, WorkspaceIcon } from '@onart/contracts';
import type { WorkspaceLookChange } from '../look-actions.ts';
import type { LookSpot } from '../look-keys.ts';
import type { PlaceRights } from '../look-place.ts';

const t = () => w().web.entities.workspace;

/**
 * `<c-workspace-look v-model:open :anchor :name :save :icon :color :place :own-place :rights :focus-name :can-delete @pick @place-change @place-reset @remove />` — the workspace's settings
 * popover (the workspace's mark opens it): the name on top, edited in place (`c-name-field`:
 * Enter or leaving the field saves through `save`, unless `taken` says the name is another workspace's, which the field says in place; Esc restores), then the colour presets as swatch tiles in one row, a search of the icons (by word and name), and the icons in a
 * grid that scrolls and draws a page of them at a time, the next as its end comes into view (the chosen one is in the first draw), both grids 10 columns wide so an icon stands under a swatch; the icons are drawn in the secondary tone, only the chosen
 * one black on a tile of the chosen colour. Then, with a `place`, the «Місце» row, one menu row high: [folder icon, «Місце», the folder where the workspace's new projects are made, cut in the middle], its tooltip the whole path and «Лише для нових колекцій», then «open» (`c-path-buttons`: the folder in Explorer; the row itself is the «change», its icon the folder with a gear) and at its end a square «Як усталено» (`place-reset`), drawn (and taking room) only while the user's own place is set (`ownPlace`). By `rights` (the device, never the width): `dialog` (the shell on the PC) the row is a button that says `place-change`; `reset` (a plain tab on the PC) the path is text and the square stays; `none` (any other device) the row is not drawn. Last, with `canDelete`, «Видалити простір» in the danger tone, its icon and word centred (it says `remove`; the owner
 * opens the delete dialog, which asks what becomes of the content). `focusName` puts the focus in the name, selected, as the popover opens (a workspace just
 * made). A pick applies at once (`pick` carries the field that changed; there is no «Застосувати»), the popover stays open so both can be
 * tried, Esc closes it (Esc in the name first restores it and leaves the focus on the chosen swatch, so a second Esc closes). Arrows move
 * the focus (← → along a row, ↑ ↓ along a column and between the name, the colours, the icons and the delete row), Enter or Space picks the
 * focused one. The chosen swatch carries a black check and the chosen icon stands on a tile of the chosen colour; `null` reads as the grey default icon. `inline` draws it in
 * place (the showcase).
 */
const props = withDefaults(
  defineProps<{
    anchor?: HTMLElement | null;
    /** The workspace's name. */
    name: string;
    /** Stores a new (trimmed) name; resolves `true` when it was stored (the rename of the menu, with its toasts). */
    save: (name: string) => Promise<boolean>;
    /** Whether a typed name is another workspace's: the name field says so as it is typed and saves nothing. */
    taken?: ((name: string) => boolean) | undefined;
    /** The workspace's icon; null: the default. */
    icon: WorkspaceIcon | null;
    /** The workspace's colour; null: grey. */
    color: WorkspaceColor | null;
    /** The folder the workspace's new projects are made in; null: the row is not drawn (not known yet). */
    place?: string | null;
    /** The user set the place himself: «Як усталено» is drawn. */
    ownPlace?: boolean;
    /** What the device may do with the place (`placeRights`); `none`: the path only. */
    rights?: PlaceRights;
    inline?: boolean;
    /** The name takes the focus when the popover opens, selected (a workspace just made). */
    focusName?: boolean;
    /** «Видалити простір» is drawn (the PC, and not for the only workspace); it says `remove`. */
    canDelete?: boolean;
  }>(),
  {
    anchor: null,
    place: null,
    ownPlace: false,
    rights: 'none',
    inline: false,
    focusName: false,
    canDelete: false,
  },
);
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{
  /** The user picked a colour or an icon. */
  pick: [change: WorkspaceLookChange];
  /** The place row (a button where the shell's folder dialog is) was pressed. */
  'place-change': [];
  /** «Як усталено» of the place row was pressed. */
  'place-reset': [];
  /** «Видалити простір…» was pressed. */
  remove: [];
}>();

/** What the place row draws (a stable object while its inputs stay); null while the place is not known. */
const placeView = computed(() =>
  props.place === null ? null : placeRowView(props.place, props.rights, props.ownPlace),
);

/** The place row was pressed: only a row with the folder dialog behind it says so. */
function onPlaceMain(): void {
  if (placeView.value?.dialog === true) {
    emit('place-change');
  }
}

/** «Як усталено» goes dim with the own place: the focus first leaves it, for the row's button or, with none, the chosen colour, so the popover's keys keep working. */
function onPlaceReset(): void {
  const row = placeView.value?.dialog === true ? controlAt({ zone: 'place', index: 0 }) : null;
  (
    row ?? root.value?.querySelector<HTMLElement>('[data-look-zone="colors"][aria-checked="true"]')
  )?.focus();
  emit('place-reset');
}

const root = ref<HTMLElement | null>(null);
const placeMain = ref<HTMLElement | null>(null);
const nameField = ref<InstanceType<typeof CNameField> | null>(null);
const chosenColor = (): WorkspaceColor => props.color ?? DEFAULT_WORKSPACE_COLOR;
const chosenIcon = (): WorkspaceIcon => props.icon ?? DEFAULT_WORKSPACE_ICON;
const { query, drawn, more, end, grow, materialState } = useLookIcons(chosenIcon, () => open.value);

// the grid scrolls: as it appears the chosen icon is brought to its middle (its cell is drawn: the first draw holds it); a chosen Material
// icon is drawn once the list of Material has arrived, and is brought to the middle then
const scroller = ref<HTMLElement | null>(null);
function centerChosen(): void {
  const box = scroller.value;
  const cell = box?.querySelector<HTMLElement>('[aria-checked="true"]');
  if (box && cell) {
    box.scrollTop = cell.offsetTop - (box.clientHeight - cell.offsetHeight) / 2;
  }
}
watch(scroller, centerChosen);
watch(materialState, (state) => {
  if (state === 'ready') {
    void nextTick(centerChosen);
  }
});
// a new search starts at the top
watch(query, () => {
  scroller.value?.scrollTo({ top: 0 });
});

/** The control at `spot`: a swatch, an icon, or the name's input. */
function controlAt(spot: LookSpot): HTMLElement | null {
  const cell = root.value?.querySelector<HTMLElement>(
    `[data-look-zone="${spot.zone}"][data-look-index="${String(spot.index)}"]`,
  );
  return cell?.querySelector<HTMLElement>('input') ?? cell ?? null;
}

/**
 * The name field ended an edit (saved, restored by Esc, or left): when that left the focus outside the popover's controls, it goes to
 * the chosen swatch, so the next Esc closes the popover instead of reaching nothing.
 */
async function keepFocus(): Promise<void> {
  await nextTick();
  if (open.value && !root.value?.contains(document.activeElement)) {
    root.value
      ?.querySelector<HTMLElement>('[data-look-zone="colors"][aria-checked="true"]')
      ?.focus();
  }
}

/** The arrows move the focus; any other key is left to the button and to the popover (Enter, Space, Esc). */
function onKeydown(event: KeyboardEvent): void {
  const target = event.target;
  if (!(target instanceof HTMLElement) || hasCommandKey(event)) {
    return;
  }
  const cell = target.closest<HTMLElement>('[data-look-zone]');
  const zone = cell?.dataset.lookZone;
  if (
    cell === null ||
    (zone !== 'name' &&
      zone !== 'colors' &&
      zone !== 'search' &&
      zone !== 'icons' &&
      zone !== 'place' &&
      zone !== 'remove')
  ) {
    return;
  }
  const key = arrowOf(event);
  const index = Number(cell.dataset.lookIndex);
  const grew = zone === 'icons' && grow(key, index);
  const next = lookMove(
    key,
    { zone, index },
    {
      colors: WORKSPACE_COLORS.length,
      icons: drawn.value.length,
      place: placeView.value?.buttons ?? 0,
      remove: props.canDelete,
    },
  );
  if (next !== null) {
    event.preventDefault();
    // an icon of the grid scrolls into view: the grid is taller than its window; a page just drawn is in the DOM a tick later
    if (grew) {
      void nextTick(() => controlAt(next)?.focus());
    } else {
      controlAt(next)?.focus();
    }
  }
}
</script>

<template>
  <c-popover
    v-model:open="open"
    :anchor="anchor"
    :label="t().menu.settings"
    align="start"
    :width="344"
    :inline="inline"
  >
    <div ref="root" class="c-workspace-look" data-testid="workspace-look" @keydown="onKeydown">
      <div
        class="c-workspace-look__name"
        data-look-zone="name"
        data-look-index="0"
        :data-popover-initial="focusName ? '' : undefined"
        :tabindex="focusName ? -1 : undefined"
        @focus="focusName && nameField?.focus()"
        @click.self="nameField?.focus()"
      >
        <c-name-field
          ref="nameField"
          class="c-workspace-look__field"
          text="title"
          :label="t().look.name"
          :name="name"
          :maxlength="WORKSPACE_NAME_MAX"
          :save="save"
          :taken="taken"
          save-on-blur
          @close="() => void keepFocus()"
        />
      </div>
      <c-divider class="c-workspace-look__sep" />
      <div class="c-workspace-look__colors" role="radiogroup" :aria-label="t().look.color">
        <button
          v-for="(hue, i) in WORKSPACE_COLORS"
          :key="hue"
          class="c-workspace-look__swatch"
          :class="`c-workspace-look__swatch_${hue}`"
          type="button"
          role="radio"
          tabindex="-1"
          :aria-checked="hue === chosenColor()"
          :aria-label="workspaceColorWords()[hue]"
          :data-popover-initial="hue === chosenColor() && !focusName ? '' : undefined"
          data-look-zone="colors"
          :data-look-index="i"
          @click="emit('pick', { color: hue })"
        >
          <c-color-tile :color="hue" :icon="hue === chosenColor() ? 'check' : undefined" />
        </button>
      </div>
      <c-divider class="c-workspace-look__sep" />
      <div
        class="c-workspace-look__search"
        data-look-zone="search"
        data-look-index="0"
        data-testid="workspace-icon-search"
      >
        <c-field v-model="query" :placeholder="t().look.searchIcon" :clear-row="false" />
      </div>
      <div ref="scroller" class="c-workspace-look__scroll">
        <c-hub-empty
          v-if="drawn.length === 0 && materialState !== 'loading'"
          test-prefix="workspace-icons"
          icon="search"
          :text="t().look.noIcons"
        />
        <div
          v-else-if="drawn.length > 0"
          class="c-workspace-look__icons"
          role="radiogroup"
          :aria-label="t().look.icon"
        >
          <button
            v-for="(glyph, i) in drawn"
            :key="glyph"
            class="c-workspace-look__icon"
            type="button"
            role="radio"
            tabindex="-1"
            :aria-checked="glyph === chosenIcon()"
            :aria-label="workspaceIconWord(glyph)"
            data-look-zone="icons"
            :data-look-index="i"
            @click="emit('pick', { icon: glyph })"
          >
            <c-color-tile
              v-if="glyph === chosenIcon()"
              :color="chosenColor()"
              :icon="workspaceIconName(glyph)"
            />
            <c-icon v-else :name="workspaceIconName(glyph)" />
          </button>
        </div>
        <div v-if="more" ref="end" class="c-workspace-look__end"></div>
        <c-progress
          v-else-if="materialState === 'loading'"
          class="c-workspace-look__wait"
          :value="null"
          :label="t().look.materialLoading"
          data-testid="workspace-icons-wait"
        />
        <c-note-line
          v-else-if="materialState === 'offline'"
          class="c-workspace-look__offline"
          role="status"
          data-testid="workspace-icons-offline"
        >
          {{ t().look.materialOffline }}
        </c-note-line>
      </div>
      <template v-if="placeView !== null">
        <c-divider class="c-workspace-look__sep" />
        <div class="c-workspace-look__place" data-testid="workspace-place">
          <component
            :is="placeView.dialog ? 'button' : 'div'"
            ref="placeMain"
            class="c-workspace-look__place-main"
            :class="{
              'c-workspace-look__place-main_button': placeView.dialog,
            }"
            :type="placeView.dialog ? 'button' : undefined"
            :tabindex="placeView.dialog ? -1 : undefined"
            :data-look-zone="placeView.dialog ? 'place' : undefined"
            :data-look-index="placeView.dialog ? 0 : undefined"
            :data-testid="placeView.dialog ? 'workspace-place-change' : undefined"
            @click="onPlaceMain"
          >
            <c-icon name="folder-gear" />
            <span class="c-workspace-look__place-label">{{ t().look.place }}</span>
            <span class="c-workspace-look__place-path" data-testid="workspace-place-path">{{
              placeView.path
            }}</span>
            <c-tooltip :target="placeMain" :text="placeView.tip" />
          </component>
          <c-path-buttons
            v-if="rights !== 'none' && place !== null"
            :path="place"
            :change="false"
            test-id="workspace-place"
          />
          <c-icon-button
            v-if="placeView.resetShown"
            class="c-workspace-look__place-reset"
            icon="revert"
            :label="t().look.placeReset"
            tabindex="-1"
            data-look-zone="place"
            :data-look-index="placeView.resetIndex"
            data-testid="workspace-place-reset"
            @click="onPlaceReset"
          />
        </div>
      </template>
      <template v-if="canDelete">
        <c-divider class="c-workspace-look__sep" />
        <button
          class="c-workspace-look__remove"
          type="button"
          tabindex="-1"
          data-look-zone="remove"
          data-look-index="0"
          data-testid="workspace-remove"
          @click="emit('remove')"
        >
          <c-icon name="trash" />
          {{ t().look.remove }}
        </button>
      </template>
    </div>
  </c-popover>
</template>

<style lang="sass" scoped>
.c-workspace-look
  display: flex
  flex-direction: column
  padding: space(3)

// the name is the popover's title, a field in place; on the phone the row is a 44 px target and a tap anywhere in it takes the field
.c-workspace-look__name
  display: flex
  align-items: center
  min-width: 0
  +phone(min-height, size(touch-target))

// the field fills the row: its ✓ slot stands at the row's right end
.c-workspace-look__field
  flex: 1

// both grids stand on the same ten columns, so an icon stands under a swatch and the colours are one even row: the colours keep the room the icons' scrollbar takes on a mouse
.c-workspace-look__colors
  +gutter-room
  display: grid
  grid-template-columns: repeat(10, minmax(0, 1fr))
  gap: space(1)

.c-workspace-look__icons
  display: grid
  grid-template-columns: repeat(10, minmax(0, 1fr))
  gap: space(1)

// every icon of the app is in the grid: it shows nine rows (the phone five and a half, so the next row hints at the scroll) and scrolls
$rows-shown: calc(9 * #{size(control-sm)} + 8 * #{space(1)})
$rows-shown-phone: calc(5.5 * #{size(touch-target)} + 5 * #{space(1)})

// the search stands over the grid, a 36 px row like every field (the icons' scrollbar gutter does not take its room)
.c-workspace-look__search
  margin-bottom: space(2)

// the marker the pager watches, below the last icon drawn
.c-workspace-look__end
  height: size(hairline)

// the end of the list while Material is on its way (a bar), and when it cannot come (a line): under the icons
.c-workspace-look__wait,
.c-workspace-look__offline
  margin-top: space(2)

// positioned so the cells' offsets are counted from the scrolling box (the chosen icon is scrolled to)
.c-workspace-look__scroll
  +stable-gutter
  position: relative
  overflow-y: auto
  max-height: $rows-shown
  +phone(max-height, $rows-shown-phone)

.c-workspace-look__sep
  margin-block: space(3)

// a cell: a swatch tile or an icon in a 32 px button (44 px high on the phone); an icon is in the secondary tone; the pick is drawn on its
// tile (the chosen swatch carries a black check, the chosen icon stands on a tile of the chosen colour), the same on the PC and the phone.
// The popover is 344 px wide so that a cell is the 28 px of its tile (344 − 24 padding − 6 gutter − 36 gaps, over ten columns)
.c-workspace-look__swatch,
.c-workspace-look__icon
  +tone(2, icon)
  display: flex
  align-items: center
  justify-content: center
  height: size(control-sm)
  +phone(height, size(touch-target))
  +squircle(sm)
  cursor: pointer
  +transition(background-color)
  &:focus-visible
    +focus-ring()
  +hover-layer

// the place row: one menu row [folder icon, «Місце», the path cut in the middle] and the square «Як усталено» only while the place is the user's own
// (no slot is held for it); the row is a pressable menu row only where the folder dialog is
.c-workspace-look__place
  display: flex
  align-items: center
  gap: space(1)

.c-workspace-look__place-main
  +menu-row
  flex: 1
  min-width: 0
  +phone(height, size(menu-row-sheet))
  // a plain text row (no dialog): no tint under the pointer
  +still

.c-workspace-look__place-main_button
  cursor: pointer
  +hover-layer

.c-workspace-look__place-label
  +text(label, 2)
  flex: none

.c-workspace-look__place-path
  +text(body)
  flex: 1
  min-width: 0
  overflow: hidden
  text-overflow: ellipsis
  white-space: nowrap
  text-align: right

.c-workspace-look__place > .c-workspace-look__place-reset
  +phone(width, size(touch-target))
  +phone(height, size(touch-target))

// «Видалити простір»: a menu row in the danger tone with its icon and word centred, 44 px high on the phone
.c-workspace-look__remove
  +menu-row
  +menu-row-danger
  justify-content: center
  cursor: pointer
  +phone(height, size(menu-row-sheet))
</style>
