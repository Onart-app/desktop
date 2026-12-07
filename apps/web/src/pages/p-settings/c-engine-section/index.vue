<script setup lang="ts">
import { CPage } from '../../../shared/ui/index.ts';
import { CSettingsEnvironment } from '../../../widgets/c-settings-environment/index.ts';
import { CSettingsFolders } from '../../../widgets/c-settings-folders/index.ts';
import { CSettingsHelperPicks } from '../../../widgets/c-settings-helper-picks/index.ts';
import { CSettingsMemory } from '../../../widgets/c-settings-memory/index.ts';

/**
 * The «Локальний рушій» section, the second of the list: the engines on this PC in one column, one `c-page` (the layer draws the insets and the hairline between its rows). First the engine block (`c-settings-environment`: ComfyUI's and llama.cpp's rows with their
 * versions, «Оновити», flags and the install's states), whose foot holds the models' and the engine's folders side by side (`c-settings-folders`, the same widget that holds the gallery's folder in «Застосунок»),
 * then the helper models it runs (`c-settings-helper-picks`: one row of the upscaler, the cut-out and the preview decoder, and the degrid row), then what governs where its parts
 * load and how they start (`c-settings-memory`: the auto-load switches, the places of the chosen model's parts and the two idle times), a row of the page (its own root is a page item, so the layer draws the hairline above it). No hairline stands under the engine block (its fill parts it from the helper row; the block ends with the page's 12 px). A widget never imports a sibling widget, so the section is
 * assembled here, in the page. The modal places it and draws the title.
 */
</script>

<template>
  <c-page data-testid="settings-engine">
    <c-settings-environment>
      <template #paths><c-settings-folders :keys="['root', 'models', 'engine']" /></template>
    </c-settings-environment>
    <c-settings-helper-picks />
    <c-settings-memory />
  </c-page>
</template>
