<script setup lang="ts">
import { computed, ref } from 'vue';

import CProviderLogo from '../c-provider-logo/index.vue';
import CProviderStack from '../c-provider-stack/index.vue';
import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';

import { pressedIcon } from '../icons/registry.ts';

import type { BrandMark } from '../c-provider-logo/brand-mark.ts';
import type { IconName } from '../icons/registry.ts';
import type { Provider } from '@onart/contracts';
import type { Keycaps } from '../../lib/index.ts';

/**
 * `<c-icon-button icon="trash" label="У кошик" kbd="Del" @click="…" />` — a 32 × 32 icon button (on the phone a transparent layer makes its touch target 48 px without moving anything; `compact` has none):
 * never bordered, a hover layer on hover only, icon-ink(2)
 * at rest and icon-ink(1) on hover and when `pressed`. The label is the accessible name and
 * the tooltip, with the shortcut as keycaps. Attributes (a placing class, `@click`) land on the
 * button, which is the root. Never shown disabled where it cannot work: render it only where it can —
 * except at the end of a range (the stepper's − and +), where `disabled` reads in icon-ink(3), and in a row that keeps every
 * icon in its place (the viewer's actions and the memory window's one engine button), where `reason` refuses it.
 * A pressed toggle swaps to its filled icon from the registry (`thumb-up` → `thumb-up-filled`, `lock-open`
 * → `lock-filled`) and takes the next level above its surface, so pressed never reads as hovered. `scrim`
 * is for a button over a picture: the shade at rest, the icon in icon-ink(1). `hint` (with `hintLines`) is the tooltip when it says more than the name (a tile's comment button shows the comment).
 * `primary` fills it white with dark ink, the primary action in a small place (the ✓ that applies a
 * typed profile name). `bright` is the quieter version for an action that may wait long: no fill, the icon in icon-ink(1) at rest. `badge` lights a small white dot at the icon's top-right corner: the thing behind the
 * button wants a look (the gear while the engine is not installed); it takes no space and is decorative (the
 * meaning lives where the state is spelled out). `danger` is the action that cannot be undone («Видалити назавжди»): the
 * icon in the danger tone at rest, red wherever it stands (over a picture too); under the pointer, pressed and on focus it takes the danger backing and the light icon, on any surface. `busy` is a call that runs
 * (the icon breathes); `waiting` is a call that stands in a queue for its turn (the icon is lit and still): both are
 * `aria-busy` and stay in icon-ink(1) even when disabled. `bare` is an icon alone, never a fill: a small icon in
 * icon-ink(2) at rest, pressed too (the icon's shape tells the state), icon-ink(1) under the pointer — the width and
 * height chain. `filled` is a quick action in a row of them (a menu's strip, a profile's page): the control fill at rest, lighter under the
 * pointer, a refused one keeps the rest fill. The default slot is for a mark that hangs on the button's corner (the bar's status dot); the button is its positioning box.
 */
const props = withDefaults(
  defineProps<{
    icon: IconName;
    /** The action, a short verb phrase: the accessible name and the tooltip. */
    label: string;
    /** What the tooltip says in place of the label, when that is longer than a name (a comment); the label stays the accessible name. */
    hint?: string | undefined;
    /** Cut `hint` at this many lines with «…». */
    hintLines?: number | undefined;
    /** The shortcut shown in the tooltip, e.g. `Ctrl+S`. */
    kbd?: Keycaps | undefined;
    /** A toggle's state: lights the button and sets `aria-pressed`; leave unset for a plain button. */
    pressed?: boolean | undefined;
    /** `compact` is 24 × 24, for a × inside a chip or a dense list row's act (the memory window). */
    size?: 'default' | 'compact';
    /** A pressed toggle shows by icon and tone only, with no fill (the seed lock inside a field). */
    quiet?: boolean;
    /** An icon alone: no fill in any state, a 16 px icon, the tertiary tone at rest, the primary under the pointer (the size chain). */
    bare?: boolean;
    /** A dark translucent fill at rest, so the icon reads over a picture (a gallery tile's quick actions). */
    scrim?: boolean;
    /** White with dark ink: the one primary action of a row (the ✓ of a profile name). */
    primary?: boolean;
    /** The primary tone at rest, with no fill: an action that waits for the user and may wait long (the ✓ of a changed profile). */
    bright?: boolean;
    /** A small dot at the corner: something behind this button needs attention. */
    badge?: boolean;
    /** A call behind this button is running: the icon breathes in the primary tone and `aria-busy` is set. */
    busy?: boolean;
    /** A call behind this button waits for its turn in a queue: the primary tone, still, and `aria-busy`. */
    waiting?: boolean;
    /** Why the action cannot work now: the button is refused (`aria-disabled`, still focusable), dimmed to the tertiary tone, and the reason is the tooltip's second line. Its click never reaches the host. */
    reason?: string | undefined;
    /** The tooltip opens over the button, not under it (a button with another one under it: a tile's apply-parameters over the dislike). */
    tipAbove?: boolean;
    /** The action cannot be undone: the danger ink (never a fill, but with `filled`, the backing under the pointer). */
    danger?: boolean;
    /** The control fill at rest: a quick action in a row of equal buttons (the menu's strip, a profile's page). */
    filled?: boolean;
    /** A provider's logo in place of the icon (a catalog's provider choice): the file as the provider gives it, never recoloured. */
    provider?: BrandMark | undefined;
    /** Several providers' logos as a stack in place of the icon (a catalog's «Усі»: the sources it includes): the button is as wide as the stack and the inset of an icon button; the stack's ring follows the button's fill. */
    providers?: readonly Provider[] | undefined;
    /** A short word before the icon (a download's size, its percent): the button is as wide as its caption, the caption 12/600 in tabular figures; the label stays the accessible name and the tooltip. */
    caption?: string | undefined;
    /** The test id of the caption. */
    captionTestid?: string | undefined;
  }>(),
  {
    caption: undefined,
    captionTestid: undefined,
    hint: undefined,
    hintLines: undefined,
    kbd: undefined,
    pressed: undefined,
    size: 'default',
    quiet: false,
    bare: false,
    scrim: false,
    primary: false,
    bright: false,
    badge: false,
    busy: false,
    waiting: false,
    danger: false,
    filled: false,
    provider: undefined,
    providers: undefined,
    reason: undefined,
    tipAbove: false,
  },
);

/** The tooltip: the action (or its `hint`), then the reason it cannot work now. */
const tip = computed(() => {
  const said = props.hint ?? props.label;
  return props.reason === undefined ? said : `${said}\n${props.reason}`;
});

const shown = computed(() => (props.pressed === true ? pressedIcon(props.icon) : props.icon));

const button = ref<HTMLElement | null>(null);

/**
 * A refused button swallows its click before any listener of the host sees it (the button keeps its focus and its tooltip).
 * It is the same `onClick` as the host's (Vue merges them, this one first), not a second `.capture` listener: Vue stamps an
 * event at its first listener and skips a later one attached within that millisecond, so a click right after the button
 * rendered never reached the host.
 */
function refuse(event: Event): void {
  if (props.reason !== undefined) {
    event.stopImmediatePropagation();
    event.preventDefault();
  }
}
</script>

<template>
  <button
    ref="button"
    class="c-icon-button"
    :class="{
      'c-icon-button_compact': size === 'compact',
      'c-icon-button_quiet': quiet,
      'c-icon-button_bare': bare,
      'c-icon-button_scrim': scrim,
      'c-icon-button_primary': primary,
      'c-icon-button_bright': bright,
      'c-icon-button_badged': badge,
      'c-icon-button_filled': filled,
      'c-icon-button_caption': caption !== undefined,
      'c-icon-button_stack': providers !== undefined,
      'c-icon-button_busy': busy,
      'c-icon-button_waiting': waiting,
      // a refused button (`reason`) takes no danger tone: it stays in the disabled ink, at rest and under the pointer
      'c-icon-button_danger': danger && reason === undefined,
      'c-icon-button_refused': reason !== undefined,
    }"
    type="button"
    :aria-label="label"
    :aria-disabled="reason === undefined ? undefined : true"
    :aria-pressed="pressed"
    :aria-busy="busy || waiting ? true : undefined"
    @click="refuse"
  >
    <span
      v-if="caption !== undefined"
      class="c-icon-button__caption"
      :data-testid="captionTestid"
      >{{ caption }}</span
    >
    <c-provider-stack v-if="providers !== undefined" :providers="providers" />
    <c-provider-logo v-else-if="provider !== undefined" :provider="provider" :tip="false" />
    <c-icon v-else :name="shown" />
    <span v-if="badge" class="c-icon-button__badge" aria-hidden="true" data-testid="icon-badge" />
    <slot />
    <c-tooltip :target="button" :text="tip" :kbd="kbd" :above="tipAbove" :lines="hintLines" />
  </button>
</template>

<style lang="sass" scoped>
.c-icon-button
  +icon-button
  // on the phone a finger's target is 48 px: a transparent layer around the 32 px box takes the touches and moves nothing
  +touch-layer

// a × inside a chip: a layer around it would take the chip's own touches
.c-icon-button_compact
  width: size(icon-btn-sm)
  height: size(icon-btn-sm)
  &::after
    content: none

// a button with a caption (a size, a percent): as wide as the caption and the icon after it, 4 px apart, its inset a touch deeper before the caption than after the icon; the caption 12/600 in the primary tone
.c-icon-button_caption
  gap: space(1)
  width: auto
  padding-inline: exception(caption-lead) space(2)
  white-space: nowrap
  +tone(1)
  +tone(1, icon)

.c-icon-button__caption
  font-variant-numeric: tabular-nums
  +text(label, 1)
  font-weight: fw(semibold)

.c-icon-button_caption :deep(.c-icon)
  width: size(icon-mark)
  height: size(icon-mark)

// a button with a stack of logos: as wide as the stack and the inset an icon has in its box; the stack's ring is the colour the button's fill has
// now (the surface at rest, lifted under the pointer, the control's fill while pressed)
$stack-inset: (size(icon-btn) - size(icon)) * .5

.c-icon-button_stack
  width: auto
  padding-inline: $stack-inset
  +can-hover
    &:hover
      --stack-ring: var(--row-hover)
  &:active
    --stack-ring: var(--row-pressed)

.c-icon-button_stack[aria-pressed='true']
  --stack-ring: var(--control)
  &:active
    --stack-ring: var(--control-pressed)

+can-hover()
  .c-icon-button_stack[aria-pressed='true']:hover
    --stack-ring: var(--control-hover)

// a button that refuses with `aria-disabled` (it stays focusable, so its tooltip still speaks): no pointer cursor
.c-icon-button[aria-disabled='true']
  cursor: default

// refused with a reason: the disabled icon step and no hover layer, the tooltip still speaks
.c-icon-button_refused
  +still
  +tone(3, icon)
  opacity: exception(refused-icon)
  +can-hover
    &:hover
      +tone(3, icon)

// the end of a range: the disabled icon step and no hover layer
.c-icon-button:disabled
  +still
  cursor: default
  +tone(3, icon)
  +can-hover
    &:hover
      +tone(3, icon)

// pressed shows by icon and tone alone: hover keeps the plain hover layer
.c-icon-button_quiet[aria-pressed='true']
  background: none
  +hover-layer

// an icon alone (the size chain): never a fill, a small icon at rest — pressed too, its shape tells — and icon-ink(1)
// under the pointer
.c-icon-button_bare,
.c-icon-button_bare[aria-pressed='true']
  +still
  +tone(2, icon)

  +can-hover
    &:hover
      +tone(1, icon)

// the focus ring hugs the 32 px box: inset it, so it never touches the neighbours of a chain between two tracks
.c-icon-button_bare:focus-visible
  outline-offset: -(space(1))

.c-icon-button_bare :deep(.c-icon)
  width: size(icon-sm)
  height: size(icon-sm)

// over a picture the fill is the shade, lifted to the menu surface under the pointer; pressed keeps the
// shade and shows by its icon alone
.c-icon-button_scrim,
.c-icon-button_scrim[aria-pressed='true']
  +on-picture(icon)

  +can-hover
    &:hover
      background: surface(raised)
  &:active
    background: surface(raised)

$badge-corner: (size(icon-btn) - size(icon)) * .5

// the attention dot sits on the icon's top-right corner and never moves the icon. The icon is cut round under the
// dot (a mask, centre `--badge-inset` from the icon's corner, whatever the button's size), so the ring is the
// fill behind the button, whichever fill it wears
.c-icon-button_badged
  --badge-inset: #{$badge-corner + size(dot) * .5 - (size(icon-btn) - size(icon)) * .5}
  position: relative

.c-icon-button_badged :deep(.c-icon)
  mask-image: radial-gradient(circle at calc(100% - var(--badge-inset)) var(--badge-inset), transparent #{size(dot) * .5 + size(ring)}, black #{size(dot) * .5 + size(ring) + .5px})

.c-icon-button_compact.c-icon-button_badged
  --badge-inset: #{$badge-corner + size(dot) * .5 - (size(icon-btn-sm) - size(icon)) * .5}

.c-icon-button__badge
  position: absolute
  top: $badge-corner
  right: $badge-corner
  width: size(dot)
  height: size(dot)
  border-radius: radius(round)
  background: accent()
  pointer-events: none

// a running call: icon-ink(1) and a breathing icon (the tone alone stays under reduced motion); a call that
// waits in a queue: the same tone, standing still. A busy button is often disabled too, and it must still read as
// lit, not as unavailable (a refused one too, under the pointer that just pressed it)
.c-icon-button_busy,
.c-icon-button_busy:disabled,
.c-icon-button_waiting,
.c-icon-button_waiting:disabled
  +tone(1, icon)

+can-hover()
  .c-icon-button_busy:hover,
  .c-icon-button_busy:disabled:hover,
  .c-icon-button_waiting:hover,
  .c-icon-button_waiting:disabled:hover
    +tone(1, icon)

.c-icon-button_busy
  :deep(.c-icon)
    +animate(c-icon-pulse, pulse, infinite)

// an action that waits for the user: icon-ink(1) at rest, no fill (the white fill is the one primary action)
.c-icon-button_bright
  +tone(1, icon)

// the white primary fill with dark ink, like the primary button
.c-icon-button_primary
  background: accent()
  color: on-light()

  +can-hover
    &:hover
      background: accent()
      color: on-light()
      +state-layer(hover, true)
  &:active
    background: accent()
    color: on-light()
    +state-layer(pressed, true)

// the destructive action: the icon in the danger tone at rest (after the shade and the hover tone, which it outranks); under the pointer,
// pressed and on focus the danger backing carries the light icon, on any surface (a refused one has no danger class and keeps the disabled ink)
.c-icon-button_danger,
.c-icon-button_danger[aria-pressed='true']
  color: signal(danger)

  +can-hover
    &:hover
      background: signal(danger, backing)
      color: accent()
  &:focus-visible,
  &:active
    background: signal(danger, backing)
    color: accent()

// a quick action on the control fill; a refused one stays on the rest fill
.c-icon-button_filled
  +control-fill
  &[aria-disabled='true']
    background: var(--control)
</style>
