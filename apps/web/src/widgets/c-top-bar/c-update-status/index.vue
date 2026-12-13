<script setup lang="ts">
import { computed } from 'vue';

import {
  updateView,
  useNewerVersion,
  useUpdateStatus,
  useUpdateWindow,
} from '../../../entities/update/index.ts';
import { f } from '../../../shared/i18n/index.ts';
import CUpdateButton from './c-update-button.vue';

/**
 * The top bar's update button, drawn only while a newer version of the app stands (`update.status`): the white button with the soft glow, and, while the act runs,
 * the grey «Оновлюю» with the percent and no glow (`c-update-button`). A press opens the update window (`useUpdateWindow`), which shows the news, or the act's progress.
 * Where it stands and how it is spaced is the bar's.
 */
const version = useNewerVersion();
const status = useUpdateStatus();
const updateWindow = useUpdateWindow();
const view = computed(() =>
  status.data.value === undefined ? undefined : updateView(status.data.value),
);
const percent = computed(() => {
  const fetched = view.value?.percent ?? null;
  return fetched === null ? null : f().percent(fetched);
});
</script>

<template>
  <c-update-button
    v-if="version !== null"
    :version="version"
    :updating="view?.installing === true"
    :percent="percent"
    @press="updateWindow.show()"
  />
</template>
