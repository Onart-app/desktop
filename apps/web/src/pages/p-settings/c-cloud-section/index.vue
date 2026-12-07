<script setup lang="ts">
import { CSettingsCloud } from '../../../widgets/c-settings-cloud/index.ts';
import { CSettingsSources, CSourceKeysPage } from '../../../widgets/c-settings-sources/index.ts';

/**
 * The «Хмарні моделі» section: the servers' models (`c-settings-cloud`: the assistant's server, the image servers) and, as its last row, «Ключі джерел» (`c-settings-sources`), whose gear opens the page of the keys (`c-source-keys-page`) in place of the groups,
 * where a catalog page's «Додати ключ» lands too. A widget never imports a sibling widget, so the section is assembled here, in the page: the cloud widget draws the slots and owns the page's open state and its Esc. The modal places it and draws the title.
 */
</script>

<template>
  <c-settings-cloud>
    <template #keys><c-settings-sources /></template>
    <template #keys-page="{ back }"><c-source-keys-page @back="back" /></template>
  </c-settings-cloud>
</template>
