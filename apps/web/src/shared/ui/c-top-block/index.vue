<script setup lang="ts">
import CDivider from '../c-divider/index.vue';

/**
 * `<c-top-block><…rows…><template #foot>…</template></c-top-block>` — the first block of a settings page (`+page-block`: its own raised fill, squircle corners, the
 * section's side inset above it): «Подяки»'s block about the project and «Локальний рушій»'s block of the two engines are this one form. The default slot is
 * the block's rows, a 12 px gap apart; the `foot` slot, when given, stands under an inset hairline (the star row of «Подяки», the engine's paths). The
 * rows carry their own side padding (16 px). The block gives the standard gap under itself (16 px, `+page-block`), so what follows sets none (a block that stands under another takes no gap above: its parent says so). The parent places it and sets its width; the custom property `--top-block-lead` on the block sets the space above its first row (16 px by default).
 */
</script>

<template>
  <section class="c-top-block">
    <slot />
    <template v-if="$slots.foot">
      <c-divider />
      <slot name="foot" />
    </template>
  </section>
</template>

<style lang="sass" scoped>
// the block stands on its own fill; its rows keep a 12 px gap, and so does the hairline (12 px above and below, the inset one)
.c-top-block
  display: flex
  flex-direction: column
  gap: space(3)
  +page-block($opens: true)
  // a page that wants more room above its top line sets `--top-block-lead` on the block (the project block of «Подяки»: 24 px)
  padding-top: var(--top-block-lead, #{space(4)})
</style>
