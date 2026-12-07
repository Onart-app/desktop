<script setup lang="ts">
import { w } from '../../../i18n/index.ts';
import { computed, ref } from 'vue';

import { isEnter, isEscape, useMenuAsk } from '../../../lib/index.ts';
import CColorTile from '../../c-color-tile/index.vue';
import CSwitch from '../../c-switch/index.vue';
import CNameField from '../../c-name-field/index.vue';
import CTooltip from '../../c-tooltip/index.vue';
import CProviderLogo from '../../c-provider-logo/index.vue';
import CProviderStack from '../../c-provider-stack/index.vue';
import CIcon from '../../icons/c-icon/index.vue';
import { pressedIcon } from '../../icons/registry.ts';
import { hasMore, isAction, metaParts } from '../menu-model.ts';
import CMenuMeta from '../c-menu-meta/index.vue';

import type { PressPoint } from '../../../lib/index.ts';
import type { IconName } from '../../icons/registry.ts';
import type { MenuItem, MenuMode } from '../menu-model.ts';

/**
 * One row of `c-menu`: [check slot or icon · label · right meta · keycaps], 32 px (44 on the phone's sheet). Where the menu's choice rows carry icons
 * (`iconColumn`) the slot is the row's icon, never a check, and the chosen row is filled (`c-menu__item_chosen`); `aria-checked` still says the state.
 * It is a button; a row with actions of its own (`item.more`) is a div, since it holds the «⋯» button (a button cannot hold a
 * button), and then also asks for those actions — a right click, the keyboard's menu key or a long press (`useMenuAsk`) and the
 * «⋯» emit `ask`. `more: 'page'` ends the row with an inward arrow in a `trail`'s square instead (two boxes, the press applies, the arrow asks). A row with a `field` is three separate things on no hover of their own: the icon in a square with its own fill (the press), a `c-name-field` that stays (it types) and its ✓, a square ending where a row's end button does. A row being renamed (`item.editing`) is a `c-name-field` instead of the label (`rename`, `rename-end`; Enter
 * ends an unchanged name too). A row with an action of its own (`item.trail`) is two boxes of one height side by side, each on
 * its own background: its part (`c-menu__main`, the icon and the name, which takes the highlight) and the action's square
 * (`trail`). A row with a `stripe` draws it (4 px, a workspace colour) before the icon slot. A switch row (`item.switch`) ends with the switch, a mirror of the state that takes no press of its own: the whole row is the press, and it reads as `menuitemcheckbox`. `pick` is a press (the click that lifts a long-pressing finger is the press's own and is dropped).
 */
/** A hint longer than this many lines is cut with «…». */
const HINT_LINES = 5;

const props = defineProps<{
  item: MenuItem;
  mode: MenuMode;
  /** The values the menu has chosen (checks of `single` and `multi`). */
  selected: readonly string[];
  /** The phone's bottom sheet: 44 px rows, no keycaps, the «⋯» always drawn. */
  sheet: boolean;
  /** Some choice row of the menu has an icon: the menu draws no check column, every row's icon stands in the one slot (empty where a row has none) and a chosen row is filled. */
  iconColumn?: boolean;
  /** The menu lines its meta up in columns (some row has an array meta) and some row has keycaps: a row without keycaps keeps their box empty, so the parts stand at one x. */
  kbdSlot?: boolean;
  /** The row is the one in the pointer's hand (`item.drag`): it stands at its place, tinted. */
  dragged?: boolean;
}>();

const emit = defineEmits<{
  /** The row was pressed. */
  pick: [];
  /** The row's own actions were asked for; `byTouch`: a finger did it. */
  ask: [point: PressPoint, byTouch: boolean];
  /** The typed name of an `editing` row was confirmed. */
  rename: [name: string];
  /** The `editing` row's name field ended. */
  'rename-end': [];
  /** The row's `trail` button was pressed. */
  trail: [];
  /** The mouse pressed a row that has `drag`: the menu follows the press and may make it a drag. */
  press: [event: PointerEvent];
}>();

/** The longest name an `editing` row takes when its entry sets no `maxlength`. */
const NAME_MAX = 64;

const menuAsk = useMenuAsk((point, byTouch) => {
  emit('ask', point, byTouch);
}, 8);

const action = (): boolean => isAction(props.item, props.mode);
/** The phone's sheet has no hover, so the option's words stand under its name (a second line); the PC reads them as the tooltip. */
const twoLines = (): boolean => props.sheet && props.item.words !== undefined;
/** A disabled row on the sheet says its reason once, as the second line: the right-hand meta (the same reason, short) would only crowd the label. */
const reasonLine = (): boolean => twoLines() && props.item.disabled === true;
/** The tooltip of the row: its own `hint`, else the option's words where the sheet does not print them. */
const tip = computed(() => props.item.hint ?? (props.sheet ? undefined : props.item.words));
const checked = (): boolean => !action() && props.selected.includes(props.item.value);
/** The row ends with an inward arrow that asks for its page (`more: 'page'`). */
const paged = (): boolean => props.item.more === 'page' && !props.item.editing;
/** The row is two boxes (its part and its own action's square), not one. */
const split = (): boolean => (props.item.trail !== undefined || paged()) && !props.item.editing;
/** A chosen row of a menu whose choice rows carry icons: it shows by a fill, as the current project does in the side panel, not by a check. */
const chosen = (): boolean => props.iconColumn === true && checked();
/** The glyph of the one slot: the row's own icon where the menu's choice rows carry icons (its fill form while the row is chosen) or the row is an action; else a check on a chosen row, else none. */
const slotName = computed<IconName | undefined>(() => {
  if (props.iconColumn === true || action()) {
    const { icon } = props.item;
    return icon !== undefined && chosen() ? pressedIcon(icon) : icon;
  }
  return checked() ? 'check' : undefined;
});

function role(): string {
  if (props.item.switch !== undefined) {
    return 'menuitemcheckbox';
  }
  if (action()) {
    return 'menuitem';
  }
  return props.mode === 'multi' && props.item.radio !== true ? 'menuitemcheckbox' : 'menuitemradio';
}

const row = ref<HTMLElement | null>(null);
const trailButton = ref<HTMLElement | null>(null);

/** A row with actions of its own, a row being renamed and a switch row are a div (a button cannot hold a button or an input). */
const tag = computed(() =>
  hasMore(props.item) ||
  props.item.trail !== undefined ||
  props.item.editing === true ||
  props.item.field !== undefined ||
  props.item.switch !== undefined
    ? 'div'
    : 'button',
);

/** The attributes of the row: its look, its value and its roles. */
function attrs(): Record<string, unknown> {
  const { item } = props;
  return {
    class: {
      'c-menu__item_chosen': chosen() && !split(),
      'c-menu__item_edit': item.editing === true,
      'c-menu__item_field': item.field !== undefined,
      'c-menu__item_icons': props.iconColumn === true,
      'c-menu__item_stacked': item.providers !== undefined,
      'c-menu__item_danger': item.danger,
      'c-menu__item_disabled': item.disabled,
      'c-menu__item_muted': item.muted,
      'c-menu__item_pulse': item.pulse,
      'c-menu__item_dragged': props.dragged === true,
      'c-menu__item_sheet': props.sheet,
      'c-menu__item_words': twoLines(),
      'c-menu__item_reason': reasonLine(),
    },
    type: tag.value === 'button' ? 'button' : undefined,
    'data-menu-value': item.value,
    role: role(),
    'aria-checked': props.item.switch ?? (action() ? undefined : checked()),
    'aria-disabled': item.disabled === true ? true : undefined,
    'data-muted': item.muted === true ? true : undefined,
    'aria-haspopup': item.children !== undefined ? 'menu' : undefined,
  };
}

/** The listeners of the row: a press, and for a row with actions of its own the right click and the long press. */
function listeners(): Record<string, (event: never) => void> {
  if (props.item.editing === true) {
    return { keydown: onEditKey };
  }
  const press = (): void => {
    if (!(hasMore(props.item) && menuAsk.press.consume())) {
      emit('pick');
    }
  };
  if (props.item.field !== undefined) {
    return { click: pressOutsideField, keydown: onFieldKey };
  }
  // a row that can be dragged hears the press of a mouse (the menu follows it)
  const dragPress = (event: PointerEvent): void => {
    if (props.item.drag !== undefined) {
      emit('press', event);
    }
  };
  if (!hasMore(props.item)) {
    return { click: press, pointerdown: dragPress };
  }
  return {
    click: press,
    contextmenu: menuAsk.onContextMenu,
    pointerdown: (event: PointerEvent) => {
      menuAsk.press.start(event);
      dragPress(event);
    },
    pointermove: menuAsk.press.move,
    pointerup: menuAsk.press.end,
    pointercancel: menuAsk.press.end,
  };
}

/** A press on a `field` row is the row's only on its icon: the field types and the gaps do nothing. */
function pressOutsideField(event: MouseEvent): void {
  if (event.target instanceof Element && event.target.closest('.c-menu__slot') !== null) {
    emit('pick');
  }
}

/** Esc in a `field` row's name that nobody changed (the field leaves it be) is the row's press. */
function onFieldKey(event: KeyboardEvent): void {
  if (isEscape(event) && event.target instanceof HTMLInputElement && !event.defaultPrevented) {
    event.preventDefault();
    event.stopPropagation();
    emit('pick');
  }
}

/** The «⋯» of the row: asks from the button's own corner. */
function onMore(event: MouseEvent): void {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  emit('ask', { x: box.left, y: box.bottom }, false);
}

/** The `save` of the name field: the owner takes the typed name, and the edit ends. */
function saveName(name: string): Promise<boolean> {
  emit('rename', name);
  return Promise.resolve(true);
}

/** Enter in the name field also ends an unchanged name (the field itself ends a changed one). */
function onEditKey(event: KeyboardEvent): void {
  if (isEnter(event) && event.target instanceof HTMLInputElement) {
    event.target.blur();
  }
}
</script>

<template>
  <component
    :is="tag"
    class="c-menu__item"
    :class="{ 'c-menu__item_split': split() }"
    ref="row"
    data-menu-row
    tabindex="-1"
    v-bind="attrs()"
    v-on="listeners()"
  >
    <span
      class="c-menu__main"
      :class="{
        'c-menu__main_chosen': chosen() && split(),
        'c-menu__main_dragged': dragged === true && split(),
      }"
    >
      <span
        v-if="item.stripe !== undefined"
        class="c-menu__stripe"
        :class="`c-menu__stripe_hue_${item.stripe}`"
        aria-hidden="true"
      />
      <span class="c-menu__slot">
        <c-color-tile
          v-if="slotName && item.hue !== undefined"
          class="c-menu__tile"
          :color="item.hue"
          :icon="slotName"
        />
        <c-provider-stack
          v-else-if="item.providers !== undefined && props.iconColumn === true"
          :providers="item.providers"
        />
        <c-provider-logo
          v-else-if="item.provider !== undefined && props.iconColumn === true"
          :provider="item.provider"
          :tip="false"
        />
        <c-icon v-else-if="slotName" :name="slotName" />
      </span>
      <c-name-field
        v-if="item.editing"
        :name="item.label"
        :save="saveName"
        text="body"
        :label="w().web.shared.ui.menu.name"
        :maxlength="item.maxlength ?? NAME_MAX"
        spread
        autofocus
        @close="emit('rename-end')"
      />
      <c-name-field
        v-else-if="item.field"
        class="c-menu__field"
        :name="item.label"
        :save="item.field.save"
        text="body"
        :label="item.field.label"
        :maxlength="item.field.maxlength"
        :check-label="item.field.check"
        :pending="item.field.pending === true"
        :taken="item.field.taken"
        :placeholder="item.field.placeholder"
        :inputmode="item.field.inputmode"
        spread
        keep-focus
        @leave="emit('pick')"
      />
      <template v-else>
        <span v-if="twoLines()" class="c-menu__label">
          <span class="c-menu__name">{{ item.label }}</span>
          <span class="c-menu__words">{{ item.words }}</span>
        </span>
        <span v-else class="c-menu__label">{{ item.label }}</span>
        <c-menu-meta
          v-if="!reasonLine() && (metaParts(item).length > 0 || item.fit !== undefined)"
          :parts="metaParts(item)"
          :fit="item.fit"
          :fit-hint="item.fitHint"
          :fit-card="item.fitCard"
        />
        <c-switch
          v-if="item.switch !== undefined"
          class="c-menu__switch"
          :model-value="item.switch"
          :label="item.label"
          aria-hidden="true"
          tabindex="-1"
        />
        <span v-if="item.kbd || kbdSlot" class="c-menu__kbd" data-menu-kbd>{{ item.kbd }}</span>
        <c-icon v-if="item.children" class="c-menu__chevron" name="chevron-right" />
      </template>
    </span>
    <button
      v-if="item.trail && !item.editing"
      ref="trailButton"
      class="c-menu__trail"
      :class="{
        'c-menu__trail_quiet': item.trail.quiet,
        'c-menu__trail_hover': item.trail.hover,
        'c-menu__trail_switch': item.trail.switch !== undefined,
      }"
      type="button"
      tabindex="-1"
      :aria-label="item.trail.label"
      :data-menu-trail="item.trail.value"
      @click.stop="emit('trail')"
    >
      <c-switch
        v-if="item.trail.switch !== undefined"
        :model-value="item.trail.switch"
        :label="item.trail.label"
        aria-hidden="true"
        tabindex="-1"
      />
      <c-icon v-else-if="item.trail.icon !== undefined" :name="item.trail.icon" />
      <c-tooltip :target="trailButton" :text="item.trail.label" />
    </button>
    <button
      v-if="paged()"
      class="c-menu__trail c-menu__trail_quiet"
      type="button"
      tabindex="-1"
      :aria-label="w().web.shared.ui.actions"
      @click.stop="onMore"
    >
      <c-icon name="chevron-right" />
    </button>
    <template v-if="!item.editing">
      <button
        v-if="item.more === true"
        class="c-menu__more"
        type="button"
        tabindex="-1"
        :aria-label="w().web.shared.ui.actions"
        @click.stop="onMore"
      >
        <c-icon name="more" />
      </button>
    </template>
  </component>
  <c-tooltip
    v-if="tip !== undefined && tip !== '' && !item.editing"
    :target="row"
    :text="tip"
    :lines="HINT_LINES"
    :no-long-press="hasMore(item)"
  />
</template>

<style lang="sass" scoped>
.c-menu__item
  flex: none
  +menu-row

.c-menu__item_sheet
  height: size(menu-row-sheet)

// a row with the option's words under its name: as tall as the two lines need, never under a plain sheet row
.c-menu__item_words
  height: auto
  min-height: size(menu-row-sheet)
  padding-top: space(2)
  padding-bottom: space(2)

// a row that picks but stands back: the tertiary tone at rest, the first step under the pointer and on focus
.c-menu__item_muted
  +tone(3)
  &:focus-visible
    +tone(1)
  +can-hover
    &:hover
      +tone(1)

.c-menu__item_muted .c-menu__meta
  +tone(3)

// the chosen row of an icon menu: the control's fill on the menu, lifted under the pointer and on focus
.c-menu__item_chosen
  +control-fill
  &:focus-visible
    background: var(--control-hover)

// in an icon menu a fill means chosen, so the keyboard's place is a ring: its tint alone would read as one more chosen row
.c-menu__item_icons:focus-visible
  +focus-ring(true)

// a row with its own actions: the «⋯» ends the row; it is there for layout and drawn on hover and focus, always on the phone
.c-menu__more
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  width: size(icon-btn)
  height: size(icon-btn)
  margin-left: auto
  margin-right: -(space(2))
  +squircle(sm)
  visibility: hidden
  +tone(2, icon)
  +can-hover
    &:hover
      +tone(1, icon)
  // a touch screen has no hover to reveal it: it is there at rest
  +touch(visibility, visible)

.c-menu__item:focus-visible .c-menu__more,
.c-menu__item:focus-within .c-menu__more,
.c-menu__item_sheet .c-menu__more
  visibility: visible

+can-hover()
  .c-menu__item:hover .c-menu__more
    visibility: visible

// the row in the pointer's hand stands at its place, tinted as under the pointer
.c-menu__item_dragged:not(.c-menu__item_split),
.c-menu__main_dragged
  background: var(--row-hover)

// a workspace's tile (24 px) stands in the 20 px slot and bleeds 2 px on each side, so every label and icon stays on its line
.c-menu__tile
  margin: -(space(.5))

// a workspace's colour as a 4 px stripe before the icon (`item.stripe`): as tall as the icon, rounded ends; the icon after it stays grey
.c-menu__stripe
  flex: none
  width: space(1)
  height: size(icon)
  border-radius: radius(xs)

+workspace-hues('c-menu__stripe_hue_', background-color)

// a plain row's part is the row itself; a row with an action of its own is two boxes of the row's height side by side:
// its part takes the highlight alone, the action is a square on its own background
.c-menu__main
  display: contents

.c-menu__item_split
  +split-row

.c-menu__item_split .c-menu__main
  +split-row(main)

.c-menu__item_split:focus-visible .c-menu__main
  background: var(--row-hover)

// the chosen row of an icon menu with an action of its own fills its part, not the action's square
.c-menu__item_split .c-menu__main_chosen
  +control-fill

.c-menu__item_split:focus-visible .c-menu__main_chosen
  background: var(--control-hover)

// the row's own action: a square of the row's height; at rest only its icon (the session's end in the danger tone, a workspace's
// settings grey, `quiet`), the square takes the danger backing under the pointer and on focus
.c-menu__trail
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  width: size(menu-row)
  height: size(menu-row)
  // its icon ends as far from the menu's right edge as the row's leading icon starts from the left
  margin-right: var(--menu-end-inset)
  +squircle(sm)
  color: signal(danger)
  +transition(background-color, color)
  +menu-row-danger
  // reached by → from the row (the keyboard's way to the action)
  &:focus-visible
    +focus-ring()

.c-menu__item_sheet .c-menu__trail
  width: size(menu-row-sheet)
  height: size(menu-row-sheet)

// a trail that is a switch is as wide as the switch needs, with the row's end inset on both sides
.c-menu__trail_switch,
.c-menu__item_sheet .c-menu__trail_switch
  width: auto
  padding: 0 space(2)

// a trail shown only on its row's hover and focus (a touch screen and the sheet have no hover: always); its box is there all along, so the row
// never shifts and → reaches it
.c-menu__trail_hover
  visibility: hidden
  +touch(visibility, visible)

// the keyboard's place (the row, then the button reached by →) shows it; a row the mouse opened the menu on, with only a script's focus, does not
.c-menu__item:focus-visible .c-menu__trail_hover,
.c-menu__trail_hover:focus-visible,
.c-menu__item_sheet .c-menu__trail_hover
  visibility: visible

+can-hover()
  .c-menu__item:hover .c-menu__trail_hover
    visibility: visible

.c-menu__trail_quiet
  +tone(2, icon)
  +hover-layer
  +can-hover
    &:hover
      +tone(1, icon)
  &:focus-visible
    background: var(--row-hover)
    +tone(1, icon)

.c-menu__chevron
  flex: none
  margin-left: space(2)
  +tone(2, icon)

.c-menu__item_edit
  cursor: text

// a row with a name field is three separate things (a back square with its own fill, the name, the ✓), none under a row hover: only
// the square presses, so it alone is lit under the pointer and on the keyboard's place
.c-menu__item_field
  +split-row
  cursor: default
  gap: space(2)
  padding: 0 space(3)

.c-menu__item_field .c-menu__slot
  align-items: center
  justify-content: center
  width: var(--menu-square)
  height: var(--menu-square)
  +squircle(sm)
  +transition(background-color, color)
  +control-fill
  cursor: pointer
  +can-hover
    &:hover
      +tone(1, icon)

.c-menu__item_field:focus-visible .c-menu__slot
  +focus-ring()

// the name field of a row stays in its line: its ✓ is a square like a row's end button, ending where one does
.c-menu__field
  --name-field-check: var(--menu-square)
  --name-field-input-h: var(--menu-square)
  --name-field-reach: calc(var(--menu-bleed) * -1)
  // the ✓ is already the row's square: its touch layer reaches past nothing (it would stand outside the sheet and make it scroll sideways)
  --row-h: var(--menu-square)

.c-menu__item_pulse
  +animate(c-chip-pulse, pulse, 2)

// a finger has no keyboard: the hint would only crowd the label
.c-menu__item_sheet .c-menu__kbd
  display: none

// the slot is always there, so labels line up whether or not a row has a check or an icon
.c-menu__slot
  display: inline-flex
  flex: none
  width: size(icon)
  height: size(icon)
  align-items: center
  // a menu with a stack of logos in a row: every slot is as wide as the widest stack (one logo or none: the icon's width stands), the labels stay level
  +provider-stack-width(var(--menu-stack), min-width)
  +tone(2, icon)

// the stack's ring follows the row's fill: the menu's surface at rest, the row's lift under the pointer and on focus, the chosen row's control fill
.c-menu__item_stacked
  --stack-ring: #{surface(raised)}
  +can-hover
    &:hover
      --stack-ring: var(--row-hover)
  &:focus-visible
    --stack-ring: var(--row-hover)
  &:active
    --stack-ring: var(--row-pressed)

.c-menu__item_stacked.c-menu__item_chosen
  --stack-ring: var(--control)
  +can-hover
    &:hover
      --stack-ring: var(--control-hover)
  &:focus-visible
    --stack-ring: var(--control-hover)
  &:active
    --stack-ring: var(--control-pressed)

.c-menu__label
  flex: 1
  min-width: 0
  +truncate

// the option's words: the setting row's description look, on its own line under the name; a narrow screen cuts nothing
.c-menu__name,
.c-menu__words
  display: block

.c-menu__words
  +text(hint)
  white-space: normal

// a disabled row's reason is one line cut with «…» (the whole line is the row's tooltip, a long press on the phone): the row stays two lines tall
.c-menu__item_reason .c-menu__words
  +truncate

// a menu names a key in plain words, as a design tool does; keycaps stay in tooltips and in the keys window. In a menu that lines its
// meta up the box is as wide as the menu's widest keycap (`--menu-kbd`, set by the menu) and a row without keys keeps it empty
.c-menu__kbd
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  min-width: var(--menu-kbd)
  margin-left: space(3)
  white-space: nowrap
  +text(small-value, 3)

// the switch ends the row, as the keycaps do; the row takes the press
.c-menu__switch
  margin-left: space(3)
  pointer-events: none

// a highlighted row lifts its icon and meta to the first step
.c-menu__item:focus-visible .c-menu__slot
  +tone(1, icon)

.c-menu__item:focus-visible .c-menu__meta
  +tone(1)

+can-hover()
  .c-menu__item:hover .c-menu__slot
    +tone(1, icon)
  .c-menu__item:hover .c-menu__meta
    +tone(1)

// a destructive row: the label in its plain role, the icon alone in the danger tone; under the pointer the backing carries both in text-ink(1)
.c-menu__item_danger
  +menu-row-danger

.c-menu__item_danger .c-menu__slot
  color: signal(danger)

.c-menu__item_danger:focus-visible .c-menu__slot,
.c-menu__item_danger:active .c-menu__slot
  +tone(1)

+can-hover()
  .c-menu__item_danger:hover .c-menu__slot
    +tone(1)

// a row that cannot act now keeps its place and its focus (arrows stop on it, so its reason is read) but takes no hover tint; its icon and
// its reason step down with the label, a hovered row too, a destructive one as well (after the rules above, which it beats)
.c-menu__item_disabled
  cursor: default
  +tone(3)
  +still
  &:focus-visible
    background: none
    +tone(3)

.c-menu__item_disabled .c-menu__slot,
.c-menu__item_disabled:focus-visible .c-menu__slot
  +tone(3, icon)

.c-menu__item_disabled .c-menu__meta,
.c-menu__item_disabled:focus-visible .c-menu__meta
  +tone(3)

+can-hover()
  .c-menu__item_disabled:hover
    +tone(3)
  .c-menu__item_disabled:hover .c-menu__slot
    +tone(3, icon)
  .c-menu__item_disabled:hover .c-menu__meta
    +tone(3)
</style>
