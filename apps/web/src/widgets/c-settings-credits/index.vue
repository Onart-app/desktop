<script setup lang="ts">
import { computed, ref } from 'vue';
import { PRODUCT_DONATE_URL, PRODUCT_NAME, PRODUCT_REPO_URL } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import {
  CField,
  CNoteLine,
  CPage,
  CPageGroup,
  CPageRow,
  CSectionHeader,
} from '../../shared/ui/index.ts';
import CCreditProject from './c-credit-project/index.vue';
import CCreditRow from './c-credit-row/index.vue';
import {
  catalogSources,
  packageCount,
  packagesMatching,
  TECHNOLOGIES,
  thanksFirst,
} from './credits.ts';
import { useThirdParty } from './use-third-party.ts';

/**
 * The «Подяки» section of the settings (the last one, on every device): at the top a large block about the project itself — the
 * wordmark, what Onart is, its GitHub link, a call to star it and to support it with money, and at the block's top right the white
 * «Підтримати проєкт», which opens the donation service (`PRODUCT_DONATE_URL`; while it is empty the button stands disabled and its
 * tooltip says why). Under it the two thanks in front (ComfyUI, llama.cpp, each with its line), the catalogs of models (Hugging Face, ComfyUI, OpenModelDB, GitHub: each with its logo, line and link), the other
 * technologies as a plain list (name, licence, link), and under a «Усі пакети» header, closed at first, the full list of third-party
 * packages with licences, read from `third-party.json`, which the build generates from the dependency trees; it can be filtered by
 * name or licence. No model is listed: the catalog shows each one with its licence. Nothing here is a setting: the page places it
 * and draws the title. The section is a `c-page`: the project block stands in it as a block of its own fill, and the groups are a page under it
 * (a group's rows are one `list` row of the layer, with no hairline between them), so the insets, the hairlines and the trailing column are the layer's.
 */
const t = () => w().web.widgets.cSettingsCredits;
const groups = () => [
  { id: 'thanks', label: t().groups.thanks(PRODUCT_NAME), rows: thanksFirst() },
  { id: 'catalogs', label: t().groups.catalogs, rows: catalogSources() },
  { id: 'technologies', label: t().groups.technologies, rows: TECHNOLOGIES },
];
const list = useThirdParty();
const open = ref(false);
const query = ref('');
const shown = computed(() => packagesMatching(list.data.value?.packages ?? [], query.value));
const count = computed(() =>
  packageCount(shown.value.length, list.data.value?.packages.length ?? 0),
);
</script>

<template>
  <c-page data-testid="settings-credits">
    <c-credit-project :repo-url="PRODUCT_REPO_URL" :donate-url="PRODUCT_DONATE_URL" />
    <!-- the groups are a page of their own: the project block's fill parts it from the first group, so no hairline stands above it -->
    <c-page>
      <c-page-group v-for="group in groups()" :key="group.id" :title="group.label">
        <c-page-row list>
          <ul class="c-settings-credits__rows" :data-testid="`credits-${group.id}`">
            <li v-for="credit in group.rows" :key="credit.name">
              <c-credit-row
                :name="credit.name"
                :provider="credit.provider"
                :engine="credit.engine"
                :gives="credit.gives"
                :license="credit.license"
                :url="credit.url"
              />
            </li>
          </ul>
        </c-page-row>
      </c-page-group>
      <template v-if="list.data.value">
        <c-page-row>
          <c-section-header
            :label="t().packages.head(list.data.value.packages.length)"
            :open="open"
            data-testid="credits-more"
            @toggle="open = !open"
          />
        </c-page-row>
        <template v-if="open">
          <c-page-row :cells="1">
            <c-field
              v-model="query"
              cell
              :label="w().common.search"
              :placeholder="t().packages.filter"
              :clear-row="false"
              data-testid="credits-search"
            >
              <template v-if="count !== undefined" #facts>
                <span data-testid="credits-count">{{ count }}</span>
              </template>
            </c-field>
          </c-page-row>
          <c-page-row v-if="shown.length > 0" list>
            <ul class="c-settings-credits__rows" data-testid="credits-packages">
              <li v-for="pkg in shown" :key="`${pkg.source}:${pkg.name}`">
                <c-credit-row light :name="pkg.name" :license="pkg.license" :url="pkg.url" />
              </li>
            </ul>
          </c-page-row>
          <c-page-row v-else>
            <c-note-line>{{ t().packages.none }}</c-note-line>
          </c-page-row>
        </template>
      </template>
      <c-page-row v-else-if="list.isPending.value">
        <p class="c-settings-credits__wait" data-testid="credits-wait">
          {{ t().packages.wait }}
        </p>
      </c-page-row>
      <c-page-row v-else>
        <c-note-line strong role="alert" data-testid="credits-failed">
          {{ t().packages.unavailable }}
        </c-note-line>
      </c-page-row>
    </c-page>
  </c-page>
</template>

<style lang="sass" scoped>
.c-settings-credits__rows
  margin: 0
  padding: 0
  list-style: none

.c-settings-credits__wait
  margin: 0
  +text(body, 3)
</style>
