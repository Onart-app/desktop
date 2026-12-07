<script setup lang="ts">
/** The three dividers: between zones, between sub-areas of a block, inside a line. */
type DividerVariant = 'zone' | 'inset' | 'vertical';

/**
 * `<c-divider />` — the 1 px hairline. `zone`: between panels and zones,
 * full-bleed. `inset` (the default): inside a block, as wide as the parent's content, so it
 * lines up with the rows and their highlights. `vertical`: a thin line inside a line of text or
 * controls, instead of «·» dots. The component sets no margins (a block never places itself):
 * the parent mixes its own class on, `<c-divider class="c-menu__sep" />`. `light` is a dark line for
 * the white primary button (like the light keycap). The line is the one of the surface it stands on (the context's `--line`).
 */
withDefaults(defineProps<{ variant?: DividerVariant; light?: boolean }>(), {
  variant: 'inset',
  light: false,
});
</script>

<template>
  <div
    class="c-divider"
    :class="[`c-divider_${variant}`, { 'c-divider_light': light }]"
    role="separator"
    :aria-orientation="variant === 'vertical' ? 'vertical' : 'horizontal'"
  />
</template>

<style lang="sass" scoped>
.c-divider_zone,
.c-divider_inset
  +divider-horizontal

.c-divider_vertical
  +divider-vertical

.c-divider_light
  background: state-dark(pressed)
</style>
