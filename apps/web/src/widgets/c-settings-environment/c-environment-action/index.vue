<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { ref } from 'vue';

import { CButton, CIcon, CTooltip } from '../../../shared/ui/index.ts';

import type { EnvironmentView } from '../../../entities/environment/index.ts';

/**
 * `<c-environment-action :view="view" :busy="starting" @press="…" @stop="…" />` — the small button at the right edge of an engine's row:
 * `install` (the download, its size as the label after a download glyph, the words «Завантажити рушій» as its tooltip; the first run's focus goes to it so Enter downloads), `retry` or `sync` at 32 px (disabled while
 * jobs wait; the sync is the white primary «Оновити рушій» and stands only when the app ships other packages: an engine that is the latest has no button; the others stand quiet);
 * grey while a start is on its way. While an install runs «Зупинити» stands in the same slot (not filled, so a near-miss on the window's close ×
 * cannot stop it). Draws nothing for a view without either. A button another device may not press while its right is off (`view.refused`) stays, grey and with the reason as its tooltip; the press does nothing. The parent places it at the end of its row.
 */
const props = defineProps<{
  view: EnvironmentView;
  /** A start is on its way: the button waits. */
  busy: boolean;
  /** Whose row it stands in: llama.cpp's buttons have testids of their own (both engines' rows are on one page). */
  engine?: 'comfy' | 'llama';
}>();
const prefix = props.engine === 'llama' ? 'llama' : 'env';
const emit = defineEmits<{ press: []; stop: [] }>();
const action = ref<{ $el: HTMLElement } | null>(null);
</script>

<template>
  <c-button
    v-if="view.action !== null"
    ref="action"
    compact
    :quiet="!view.action.primary"
    :idle="view.refused !== null"
    :disabled="(!view.enabled && view.refused === null) || busy"
    :aria-label="view.action.title"
    :data-env-primary="view.action.primary || view.action.kind === 'install' ? '' : undefined"
    data-env-first
    :data-testid="`${prefix}-action`"
    @click="emit('press')"
  >
    <c-icon v-if="view.action.icon !== undefined" :name="view.action.icon" />
    {{ view.action.label }}
    <c-tooltip
      v-if="view.refused !== null || view.action.title !== undefined"
      :target="action?.$el ?? null"
      :text="view.refused ?? view.action.title ?? ''"
    />
  </c-button>
  <c-button
    v-if="view.stop"
    compact
    quiet
    data-env-first
    :data-testid="`${prefix}-stop`"
    @click="emit('stop')"
  >
    {{ w().common.stop }}
  </c-button>
</template>
