<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { ref } from 'vue';

import { shortcutKeys } from '../../lib/index.ts';
import CCatalogMarks from '../c-catalog-card/c-catalog-marks/index.vue';
import CCatalogStats from '../c-catalog-card/c-catalog-stats/index.vue';
import CIcon from '../icons/c-icon/index.vue';
import CIconButton from '../c-icon-button/index.vue';
import CProviderLogo from '../c-provider-logo/index.vue';
import CTooltip from '../c-tooltip/index.vue';

import type { CatalogStats, HeadMark } from '../c-catalog-card/catalog-card-types.ts';
import type { Provider } from '@onart/contracts';

/**
 * `<c-hub-head test-prefix="lora" title="pencil-sketch" url="https://huggingface.co/…" :stats="{ likes: '1,2K' }" :marks="[{ icon: 'recommended-file-filled', label: 'Рекомендує студія' }]" @back />` — the head row of a hub model's page: ← «Назад» [Esc] at the leading edge, always on its fill (the attribute
 * `data-<test-prefix>-back`, where focus lands), the name 16/600 after it and, right after the name, the `marks` (`c-catalog-marks`: each an icon with its tooltip, the crown of a model the studio advises, how it runs here); at the trailing edge the model's `stats` (the likes, the downloads: `c-catalog-stats`), then one `external-link`
 * «Відкрити сторінку» (a link that opens in a new tab; absent until the card has its address). The `actions` slot holds the page's own buttons before the link. On the `phone` the settings bar has the
 * «Назад» (it steps back as Esc does), so the row draws none. The row has no padding or fill of its own: the block it stands in gives them. «Встановити» and «Видалити» are not here: the model's status row has them (`c-hub-installed`).
 * Test ids: `<test-prefix>-back`, `-detail-title`, `-head-mark` (one per mark, `data-mark` its icon), `-open-hf`.
 */
const props = defineProps<{
  testPrefix: string;
  title: string;
  url: string | undefined;
  /** The likes, downloads and memory mark beside the name; none leaves them out. */
  stats?: CatalogStats | undefined;
  /** Where the model's list comes from: its logo stands before the name; none leaves it out. */
  provider?: Provider | undefined;
  /** The icons right after the name, each with its tooltip; none leaves them out. */
  marks?: readonly HeadMark[] | undefined;
  /** The phone's settings bar has the «Назад»: the row draws none. */
  phone?: boolean | undefined;
}>();
const emit = defineEmits<{ back: [] }>();

const link = ref<HTMLElement | null>(null);
const backAttr = `data-${props.testPrefix}-back`;
</script>

<template>
  <div class="c-hub-head">
    <c-icon-button
      v-if="phone !== true"
      class="c-hub-head__back"
      icon="back"
      :label="w().web.shared.ui.back"
      :kbd="shortcutKeys('control.back')"
      :[backAttr]="''"
      :data-testid="`${testPrefix}-back`"
      @click="emit('back')"
    />
    <div class="c-hub-head__name">
      <c-provider-logo
        v-if="provider !== undefined"
        class="c-hub-head__provider"
        :provider="provider"
        :data-testid="`${testPrefix}-head-provider`"
      />
      <h3 class="c-hub-head__title" :data-testid="`${testPrefix}-detail-title`">{{ title }}</h3>
      <c-catalog-marks :marks="marks ?? []" :test-prefix="`${testPrefix}-head`" />
    </div>
    <div class="c-hub-head__end">
      <c-catalog-stats
        v-if="stats !== undefined"
        class="c-hub-head__stats"
        :stats="stats"
        :test-prefix="testPrefix"
      />
      <slot name="actions" />
      <a
        v-if="url !== undefined"
        ref="link"
        class="c-hub-head__link"
        :href="url"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="w().common.openPage"
        :data-testid="`${testPrefix}-open-hf`"
      >
        <c-icon name="external-link" />
        <c-tooltip :target="link" :text="w().common.openPage" />
      </a>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// ← at the leading edge, the name and its marks after it, the stats and one 32 px link at the trailing edge: the row is as high as a control
.c-hub-head
  display: flex
  align-items: center
  column-gap: space(3)
  min-height: size(icon-btn)

// ← shows its fill at rest, on the surface it stands on
.c-hub-head .c-hub-head__back
  flex: none
  +control-fill

// the name and its marks: the marks stand close to it, a mark belongs to the name
.c-hub-head__name
  display: flex
  flex: 0 1 auto
  align-items: center
  gap: space(2)
  min-width: 0

.c-hub-head__title
  flex: 0 1 auto
  min-width: 0
  margin: 0
  +text(title)
  +truncate

.c-hub-head__stats
  flex: none

.c-hub-head__end
  display: flex
  flex: none
  align-items: center
  gap: space(3)
  margin-inline-start: auto

.c-hub-head__link
  +icon-button
</style>
