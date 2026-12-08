<script setup lang="ts">
import { CReportRow } from '../../../features/transfer/index.ts';
import { appShellBridge } from '../../../shared/lib/index.ts';
import { CPage, CPageRow } from '../../../shared/ui/index.ts';
import {
  CSettingsAutostart,
  CSettingsLook,
  CSettingsZoom,
} from '../../../widgets/c-settings-app/index.ts';
import { CSettingsFolders } from '../../../widgets/c-settings-folders/index.ts';
import { CSettingsHistory } from '../../../widgets/c-settings-history/index.ts';
import { CSettingsKeys } from '../../../widgets/c-settings-keys/index.ts';
import { CSettingsUpdate } from '../../../widgets/c-settings-update/index.ts';
import CFirstRunRow from './c-first-run-row/index.vue';

/**
 * The «Застосунок» section, the first of the list on every device: the program's own preferences in one column, one `c-page` (the layer draws the insets and the hairlines between its rows). It opens on the Onart block
 * (`c-settings-update`: the version, what the last check found, «Подяки» and the update's act, the page's main block), then «Мова | Тема» (`c-settings-look`), then «Галерея» alone across its row, in the window as in a tab (`c-settings-folders` for the gallery's folder, the models' and the engine's are in the engine block of «Локальний рушій»; the data folder is fixed in the Onart folder and has no row), and two rows of two halves split by a vertical hairline: «Дій в історії | Масштаб»
 * (`c-settings-history`, `c-settings-zoom`) and «Клавіші однією літерою | Запускати разом із Windows» (`c-settings-keys`, `c-settings-autostart`). A right cell that is not drawn (a browser or the phone has no shell, no login item) gives the row to its left cell.
 * Two rows of one act close the list: «Звіт для підтримки» (`c-report-row`: one file with the logs) and «Перше налаштування» (`c-first-run-row`: its status and «Відкрити»).
 * The keys of the sources are in «Хмарні моделі». A widget never imports a sibling widget, so the section is assembled here, in the page, from widgets that each keep their own state, gate and tests.
 * Another device reads the same facts and changes nothing; the shell's cells are not drawn there (no bridge). The modal places it and draws the title.
 */
const inShell = appShellBridge() !== undefined;
</script>

<template>
  <div class="c-app-section" data-testid="settings-app">
    <c-page>
      <c-settings-update />
      <c-settings-look />
      <c-page-row :cells="1">
        <c-settings-folders :keys="['gallery']" />
      </c-page-row>
      <c-page-row :cells="inShell ? 2 : 1" class="c-app-section__pair c-app-section__sliders">
        <c-settings-history />
        <c-settings-zoom v-if="inShell" />
      </c-page-row>
      <c-page-row :cells="inShell ? 2 : 1" class="c-app-section__pair">
        <c-settings-keys />
        <c-settings-autostart v-if="inShell" />
      </c-page-row>
      <c-page-row :cells="1">
        <c-report-row />
      </c-page-row>
      <c-page-row :cells="1">
        <c-first-run-row />
      </c-page-row>
    </c-page>
  </div>
</template>

<style lang="sass" scoped>
// a right cell that is not drawn (a browser, a shell that does not zoom, no login item) gives the row to the left one
.c-app-section__pair:has(> :only-child)
  grid-template-columns: minmax(0, 1fr)

// «Масштаб» is a taller cell (the label over − and +): the slider beside it stands in the middle of the row
.c-app-section__sliders
  align-items: center
</style>
