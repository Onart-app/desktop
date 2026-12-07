<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CButton, CDivider, CIcon, CTooltip, CTopBlock } from '../../../shared/ui/index.ts';

import type { HardwareBanner } from '../hardware.ts';

/**
 * `<c-hardware-banner :banner="view.hardware" @act="…" />` — what this PC can do and the one act that fits it, the one form of every place the hardware
 * is said (the engine section's top, the first run's engine screen, the two model catalogs), built from the parts of «Подяки»'s top block
 * (`c-top-block`): a head row with an icon tile, the tier as the title and at the right the one white button («Завантажити рушій» for a card and no engine, «Підключити сервер» for a PC
 * with no card), a line of facts (the card and its memory, a vertical hairline between), a line for each warning and, under the block's hairline,
 * the foot line of a download (what the engine is, what it takes). The button presses (`act`) and the parent does it: the download is the engine's
 * install, the server opens the servers' section (`connectable`; elsewhere it stands inactive). A download the studio refuses to this device
 * (`refused`) stays grey with the reason as its tooltip. Draws nothing without a banner. The parent places it and sets its width.
 */
const props = defineProps<{
  banner: HardwareBanner | null;
  /** The download can be pressed (the queue is idle, no start is on its way). */
  enabled?: boolean;
  /** Why another device may not press the download (its right is off); null where it can. */
  refused?: string | null;
  /** The «Підключити сервер» presses (the parent can open the servers' section). */
  connectable?: boolean;
}>();
const emit = defineEmits<{ act: [act: 'download' | 'connect-server'] }>();

const act = ref<{ $el: HTMLElement } | null>(null);
const icon = computed(() => (props.banner?.tier === 'none' ? 'server' : 'gpu'));
const inactive = computed(() =>
  props.banner?.act === 'download' ? props.enabled === false : props.connectable !== true,
);
</script>

<template>
  <c-top-block
    v-if="banner !== null"
    class="c-hardware-banner"
    :data-tier="banner.tier"
    data-testid="env-hardware"
  >
    <div class="c-hardware-banner__head">
      <span class="c-hardware-banner__tile"><c-icon :name="icon" /></span>
      <h3 class="c-hardware-banner__title" data-testid="env-hardware-title">{{ banner.title }}</h3>
      <c-button
        v-if="banner.act === 'download'"
        ref="act"
        compact
        class="c-hardware-banner__act"
        :idle="refused != null"
        :disabled="inactive && refused == null"
        data-env-primary
        data-env-first
        data-testid="env-action"
        @click="emit('act', 'download')"
      >
        {{ w().common.engineDownload }}
        <c-tooltip v-if="refused != null" :target="act?.$el ?? null" :text="refused" />
      </c-button>
      <c-button
        v-else-if="banner.act === 'connect-server'"
        compact
        class="c-hardware-banner__act"
        :disabled="inactive"
        data-testid="env-connect-server"
        @click="emit('act', 'connect-server')"
      >
        {{ w().common.connectServer }}
      </c-button>
    </div>
    <p class="c-hardware-banner__facts" data-testid="env-hardware-facts">
      <template v-for="(fact, at) in banner.facts" :key="fact">
        <c-divider v-if="at > 0" variant="vertical" />
        <span>{{ fact }}</span>
      </template>
    </p>
    <p
      v-for="line in banner.warnings"
      :key="line"
      class="c-hardware-banner__warning"
      data-testid="env-hardware-warning"
    >
      <c-icon class="c-hardware-banner__alert" name="alert" />
      <span>{{ line }}</span>
    </p>
    <template v-if="banner.foot !== null" #foot>
      <p class="c-hardware-banner__foot" data-testid="env-hardware-foot">{{ banner.foot }}</p>
    </template>
  </c-top-block>
</template>

<style lang="sass" scoped>
// the head: the tile, the tier and the act at the right edge, one 32 px row; the rows below stand on the head's own 16 px side inset
// a window too narrow for the tier and the act drops the act under the title, on the same right edge, rather than break its label
.c-hardware-banner__head
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(2) space(3)
  padding: 0 space(2) 0 space(4)
  +row(icon-btn)

.c-hardware-banner__tile
  +icon-tile(size(icon-btn))

.c-hardware-banner__title
  flex: 1 1 auto
  min-width: min-content
  margin: 0
  +text(value)

.c-hardware-banner__act
  flex: none
  margin-left: auto
  white-space: nowrap

.c-hardware-banner__facts,
.c-hardware-banner__warning,
.c-hardware-banner__foot
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(1) space(3)
  margin: 0
  padding: 0 space(4)
  +text(label)

.c-hardware-banner__warning
  gap: space(2)

.c-hardware-banner__alert
  flex: none
  color: signal(warning)
</style>
