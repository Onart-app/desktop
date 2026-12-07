<script setup lang="ts">
/**
 * `<c-button @click="…">Згенерувати <c-kbd light keys="Ctrl+Enter" /></c-button>` — the primary
 * action: the only filled button of the studio, white with dark ink, 40 px high; at
 * most one per popover. The parent places and sizes it (a block sets no outer geometry). Attributes
 * (`@click`, `disabled`, a placing class) land on the button, which is the root. `shake` plays a short
 * shake for a press that could not start (an empty prompt): set it, and clear it on `animationend`.
 * `compact` makes it 32 px high; `small` (with `quiet`) is a text action among a head's own words: one text line high, the label's size and tone, the primary tone under the pointer (a role's «Авто»); `quiet` drops the fill (secondary ink, a hover layer): the second choice next to a primary one.
 * `danger` is the destructive action, never filled at rest: it takes the danger backing under the pointer («Очистити кошик», «Видалити назавжди»).
 * `busy` is a call behind the button that runs: `aria-busy` is set and a quiet button keeps its secondary ink even when disabled.
 * `idle` draws the button grey while it still takes a press (there is nothing to send yet: the press tells why). `square` makes it as wide as it is
 * high, with its icon alone. The `aside` slot holds the facts that change beside the word (a count, a time, the keys): the word and the facts stand as one group centred in the button, and each fact takes its real width (never a box of the widest value), so the
 * group, the word with it, may move when a fact changes or is absent. `href` makes the root a link that opens the page in a new tab (the way a credit row does): the same look, for the one primary action that leaves the studio.
 */
withDefaults(
  defineProps<{
    shake?: boolean;
    /** 32 px instead of 40, for a choice that sits in a line of facts (the «Теки» section's «Перенести»). */
    compact?: boolean;
    /** One text line high, in the label's size and tone: a text action standing among a head's words (with `quiet`). */
    small?: boolean;
    /** Not filled: the secondary action beside a primary one (the same slot and size, no fill). */
    quiet?: boolean;
    /** The action cannot be undone: no fill at rest, the danger backing under the pointer. */
    danger?: boolean;
    /** A call behind the button runs: `aria-busy`, and a disabled quiet button stays in the secondary ink. */
    busy?: boolean;
    /** Grey like a disabled button, but it still takes a press. */
    idle?: boolean;
    /** As wide as it is high; the content is one icon. */
    square?: boolean;
    /** The page the button opens in a new tab; the root is then a link, not a button. */
    href?: string | undefined;
  }>(),
  {
    shake: false,
    compact: false,
    quiet: false,
    small: false,
    danger: false,
    busy: false,
    idle: false,
    square: false,
    href: undefined,
  },
);

const emit = defineEmits<{ 'shake-end': [] }>();
</script>

<template>
  <component
    :is="href === undefined ? 'button' : 'a'"
    class="c-button"
    :class="{
      'c-button_shake': shake,
      'c-button_compact': compact,
      'c-button_quiet': quiet,
      'c-button_small': small,
      'c-button_danger': danger,
      'c-button_busy': busy,
      'c-button_idle': idle,
      'c-button_square': square,
      'c-button_split': $slots.aside !== undefined,
    }"
    :type="href === undefined ? 'button' : undefined"
    :href="href"
    :target="href === undefined ? undefined : '_blank'"
    :rel="href === undefined ? undefined : 'noopener noreferrer'"
    :aria-busy="busy ? true : undefined"
    @animationend="emit('shake-end')"
  >
    <template v-if="$slots.aside">
      <span class="c-button__word"><slot /></span>
      <span class="c-button__aside"><slot name="aside" /></span>
    </template>
    <slot v-else />
  </component>
</template>

<style lang="sass" scoped>
.c-button
  display: flex
  align-items: center
  justify-content: center
  gap: space(2)
  height: size(generate)
  padding: 0 space(4)
  +squircle(sm)
  +text(value)
  background: accent()
  color: on-light()
  +transition(background-color, color)
  +can-hover
    &:hover
      +state-layer(hover, true)
  &:focus-visible
    +focus-ring
  &:disabled
    background: var(--control)
    background-image: none
    +tone(3)
    cursor: default
    // a line in the button stands on this fill, not on the surface under it
    --line: var(--control-line)
    // the keycaps of its hint would take the button's own fill and read as bare text: they stand one lift above it
    --keycap: var(--lit-hover)

// the word and the changing facts are one group, centred; each fact takes its real width, so the group may move as a fact changes
.c-button_split
  justify-content: center
  gap: space(2)

.c-button__word
  display: flex
  flex: none
  align-items: center
  gap: space(2)
  min-width: 0

.c-button__aside
  display: flex
  flex: none
  align-items: center
  gap: space(2)

.c-button_square
  flex: none
  width: size(generate)
  padding: 0

// nothing to send yet: the grey of a disabled button, and the press still lands. The press is live, so the word keeps the label ink (a
// disabled button's tone(3) is under 4.5 : 1 on this grey)
.c-button_idle
  +tone(2)
  +control-fill
  --line: var(--control-line)
  --keycap: var(--lit-hover)

.c-button_compact
  // the height of its row (`+row`), 32 in none
  height: row-h(control-sm)
  padding: 0 space(3)

.c-button_quiet
  background: none
  +tone(2)
  +hover-layer
  &:disabled
    background: none
    +tone(3)

// after `quiet`, so it wins: the label's own size and tone, lit under the pointer
.c-button_small
  height: auto
  padding: 0 space(2)
  +text(label, 3)
  +can-hover
    &:hover
      +tone(1)

.c-button_quiet.c-button_busy:disabled
  +tone(2)

.c-button_danger
  background: none
  +tone(1)
  +can-hover
    &:hover
      background: signal(danger, backing)
  &:active
    background: signal(danger, backing)
  &:disabled
    background: none
    +tone(3)

.c-button_shake
  +animate(c-button-shake, slow)
</style>
