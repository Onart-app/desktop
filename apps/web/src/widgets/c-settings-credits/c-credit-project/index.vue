<script setup lang="ts">
import { computed, ref } from 'vue';
import { PRODUCT_NAME } from '@onart/contracts';

import { w } from '../../../shared/i18n/index.ts';
import { CButton, COnartMark, CTooltip, CTopBlock } from '../../../shared/ui/index.ts';
import CCreditRow from '../c-credit-row/index.vue';
import { addressOf, supportAction } from '../credits.ts';

/**
 * `<c-credit-project repo-url="https://github.com/…" donate-url="https://…" />` — the page's first, main block of «Подяки» (`c-top-block`, the form «Локальний рушій»'s engine block shares):
 * the wordmark (24 px) with the white «Підтримати проєкт» at the block's top right, what Onart is in a line at 14 px (the body role), at a narrow measure, and under a hairline
 * the row that is the call to star the project: a white filled star on a square grey tile, «Поставити зірку на GitHub» and the repository's address, which opens as a
 * credit row opens. The button opens `donateUrl` as a link; while it is empty the button stands disabled (still focusable, a press opens
 * nothing), its tooltip says why, and the line that calls the reader to support the project with money is not drawn. Both addresses are
 * props, so each state is mountable alone; the section passes the product's.
 */
const props = defineProps<{
  /** The repository's address; the star row opens it. */
  repoUrl: string;
  /** The donation service's address; empty until one is picked. */
  donateUrl: string;
}>();

const support = computed(() => supportAction(props.donateUrl));
// the box carries the tooltip: a refused button stays focusable, so the hint speaks for the pointer and the keyboard
const supportBox = ref<HTMLElement | null>(null);
</script>

<template>
  <c-top-block class="c-credit-project" data-testid="credits-project">
    <div class="c-credit-project__head">
      <h3 class="c-credit-project__name">
        <c-onart-mark size="block" />
        <span class="c-credit-project__sr">{{ PRODUCT_NAME }}</span>
      </h3>
      <span ref="supportBox" class="c-credit-project__support">
        <c-button
          :href="support.href"
          :idle="support.href === undefined"
          :aria-disabled="support.href === undefined ? 'true' : undefined"
          data-testid="credits-support"
        >
          {{ w().common.supportProject }}
        </c-button>
        <c-tooltip :target="supportBox" :text="support.reason ?? ''" above />
      </span>
    </div>
    <p class="c-credit-project__about">
      <span class="c-credit-project__about-text">{{ w().web.widgets.cSettingsCredits.about }}</span>
    </p>
    <p v-if="support.href !== undefined" class="c-credit-project__call" data-testid="credits-call">
      {{ w().common.supportCall }}
    </p>
    <template #foot>
      <c-credit-row
        icon="favorite-filled"
        :name="w().common.starOnGithub"
        :gives="addressOf(repoUrl)"
        :url="repoUrl"
        data-testid="credits-repo"
      />
    </template>
  </c-top-block>
</template>

<style lang="sass" scoped>
// the block's top line stands 24 px under its top (the engine block that shares the form keeps its 16)
.c-credit-project
  --top-block-lead: calc(#{space(4)} + #{space(2)})

// the head, the line on what Onart is and the call stand on the page's side inset; the button's right edge is the rows' trailing column's end
.c-credit-project__head
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  +page-padding
  padding-block: 0

.c-credit-project__name
  display: flex
  align-items: center
  margin: 0
  +tone(1)

// the name is read by a screen reader; the mark beside it is decoration
.c-credit-project__sr
  +sr-only

.c-credit-project__support
  flex: none

// what Onart is: a body-size (14 px) line, ink 1, at a narrow measure (432 px with the page's insets): the measure is the text's, so the paragraph keeps the page's edges
.c-credit-project__about
  margin: 0
  +page-padding
  padding-block: 0
  +text(body, 1)

.c-credit-project__about-text
  --about-measure: calc(#{size(about-w)} - 2 * var(--page-inset-x, #{space(4)}))
  display: block
  max-width: var(--about-measure)

.c-credit-project__call
  margin: 0
  +page-padding
  padding-block: 0
  +text(label, 2)
</style>
