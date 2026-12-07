<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { frameActionWords } from '../../../features/frame-actions/index.ts';
import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';

/** «Видалити назавжди»: the frame menu's own words for it. */
const purgeLabel = (): string => frameActionWords('purge').label;

/**
 * `<c-gallery-tile-actions :can-purge @restore @purge />` — the quick actions in the bar of a gallery tile in the trash view
 * (ui-controls): «Відновити» and, while `canPurge` (the PC alone), the red «Видалити назавжди». («Застосувати параметри» is the tile's
 * corner chip, not the bar's.) Plain buttons with the tooltip above that take no tab stop; a click or double click on one never
 * reaches the tile (it would select or open the frame). The root only groups them: the tile's bar lays the buttons out
 * and hides them all at once where its «⋯» stands for them.
 */
defineProps<{
  /** This device may delete frames for good. */
  canPurge: boolean;
}>();

const emit = defineEmits<{
  restore: [];
  purge: [];
}>();
</script>

<template>
  <div>
    <c-icon-button
      icon="restore"
      :label="w().common.restore"
      data-testid="tile-restore"
      :kbd="shortcutKeys('frame.restore')"
      tip-above
      tabindex="-1"
      @click.stop="emit('restore')"
      @dblclick.stop
    />
    <c-icon-button
      v-if="canPurge"
      icon="delete-forever"
      :label="purgeLabel()"
      data-testid="tile-purge"
      :kbd="shortcutKeys('frame.trash')"
      tip-above
      danger
      tabindex="-1"
      @click.stop="emit('purge')"
      @dblclick.stop
    />
  </div>
</template>
