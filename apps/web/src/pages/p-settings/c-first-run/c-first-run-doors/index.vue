<script setup lang="ts">
import { starterCaption, starterNote } from '../../../../entities/model-files/index.ts';
import { useModelsDoor } from '../../../../entities/settings/index.ts';
import { useSettingsNav } from '../../../../features/settings-nav/index.ts';
import { w } from '../../../../shared/i18n/index.ts';
import { isLoopbackHost } from '../../../../shared/lib/index.ts';
import { CDivider, CIconButton, CSettingRow, CStarterRow } from '../../../../shared/ui/index.ts';
import { CRecommendedModel } from '../../../../widgets/c-settings-models/index.ts';
import { MODEL_DOORS } from '../first-run-view.ts';

import type { useStarterAssistant } from '../use-starter-assistant.ts';

/**
 * `<c-first-run-doors :assistant />` — what the first run's «Моделі» screen holds: the two starter rows, the image model the studio offers for this PC (`c-recommended-model`) and the assistant it offers (`assistant`, the window's own `useStarterAssistant`),
 * each with its size and its download, and under them the three doors into the settings, each a settings row named as its section is and a
 * quiet icon button that opens it (its tooltip is «Відкрити»): the image models, the assistant's language models and the servers' models. A door hides the first-run window and it returns on the same screen when the settings close.
 * Nothing is downloaded by the screen opening: a download is the press on a row.
 */
defineProps<{ assistant: ReturnType<typeof useStarterAssistant> }>();
const nav = useSettingsNav();
// the form follows the device: another device downloads by the right «Моделі»
const phone = !isLoopbackHost(window.location.hostname);
const door = useModelsDoor();
</script>

<template>
  <div class="c-first-run-doors" data-testid="first-run-doors">
    <c-recommended-model :phone="phone" :door="door" />
    <template v-if="assistant.row.value !== null">
      <c-starter-row
        tile="teal"
        icon="comment"
        :title="assistant.row.value.title"
        :facts="w().web.pages.pSettings.firstRun.starter.assistantFacts"
        :license="assistant.row.value.license"
        :state="assistant.row.value.state"
        :caption="starterCaption(assistant.row.value.state, assistant.row.value.size)"
        :progress="assistant.row.value.progress"
        :note="starterNote(assistant.row.value.progress)"
        :refusal="assistant.refusal.value"
        test-prefix="starter-assistant"
        @download="() => void assistant.download()"
        @cancel="() => void assistant.cancel()"
      />
      <c-divider />
    </template>
    <template v-for="(entry, index) in MODEL_DOORS" :key="entry.section">
      <c-divider v-if="index > 0" />
      <c-setting-row
        class="c-first-run-doors__door"
        :title="entry.title"
        :data-testid="`first-run-door-${entry.section}`"
      >
        <c-icon-button
          icon="chevron-right"
          :label="w().web.features.frameActions.rows.open"
          :data-testid="`first-run-open-${entry.section}`"
          @click="nav.open('other', entry.section)"
        />
      </c-setting-row>
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-first-run-doors
  display: flex
  flex-direction: column

// a door has a name and no description: the row's description line is not drawn, so the name stands level with its button
.c-first-run-doors__door :deep(.c-setting-row__sub)
  display: none
</style>
