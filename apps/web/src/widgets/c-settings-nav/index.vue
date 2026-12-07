<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { CNavRow } from '../../shared/ui/index.ts';

import { navStep, stepTo } from './nav-keys.ts';

import type { SettingsNavItem } from './nav-item.ts';

/**
 * `<c-settings-nav :sections="…" current="llm" titled pin-foot @select="…" />` — the settings page's list of
 * sections: the head «Налаштування» (styled like «Колекції»; `titled` draws it, the phone's page has its own
 * header) and a `c-nav-row` per section, the current one with the pressed tint. The sections marked `foot` stand in the foot, as the collections panel's
 * foot does: with `pin-foot` fixed under a hairline while the list above them scrolls, else as the list's last rows. ↑ ↓ move between the rows and,
 * with `move-opens`, open the row they land on (desktop); on the phone they only move. `focusCurrent()`
 * (exposed) puts the focus on the current row, else the first. The parent places it.
 */
const props = defineProps<{
  sections: readonly SettingsNavItem[];
  /** The id of the open section, or null on the phone's list. */
  current: string | null;
  titled?: boolean;
  /** ↑ ↓ open the row they land on. */
  moveOpens?: boolean;
  /** The foot rows stand fixed under a hairline, the list scrolling above them (the PC); off, they are the list's last rows (the phone). */
  pinFoot?: boolean;
}>();
const emit = defineEmits<{
  /** A row was pressed, or an arrow landed on it. */
  select: [id: string];
}>();

const title = () => w().web.widgets.cSettingsNav.title;
const root = ref<HTMLElement | null>(null);
const main = computed(() => props.sections.filter((section) => section.foot !== true));
const foot = computed(() => props.sections.filter((section) => section.foot === true));

function rows(): HTMLElement[] {
  return [...(root.value?.querySelectorAll<HTMLElement>('[data-section]') ?? [])];
}

/** Focuses the current row, else the first. */
function focusCurrent(): void {
  const all = rows();
  (all.find((row) => row.dataset.section === props.current) ?? all[0])?.focus();
}

function onKeydown(event: KeyboardEvent): void {
  const step = navStep(event);
  if (step === 0) {
    return;
  }
  event.preventDefault();
  const all = rows();
  const next = all[stepTo(all.length, all.indexOf(document.activeElement as HTMLElement), step)];
  next?.focus();
  if (props.moveOpens && next?.dataset.section !== undefined) {
    emit('select', next.dataset.section);
  }
}

defineExpose({ focusCurrent });
</script>

<template>
  <nav ref="root" class="c-settings-nav" :aria-label="title()" @keydown="onKeydown">
    <header v-if="titled" class="c-settings-nav__head">
      <h2 class="c-settings-nav__title">{{ title() }}</h2>
    </header>
    <ul class="c-settings-nav__items" :class="{ 'c-settings-nav__items_pinned': pinFoot }">
      <li v-for="section in pinFoot ? main : sections" :key="section.id">
        <c-nav-row
          :icon="section.icon"
          :label="section.label"
          :current="section.id === current"
          :data-section="section.id"
          @click="emit('select', section.id)"
        />
      </li>
    </ul>
    <ul v-if="pinFoot && foot.length > 0" class="c-settings-nav__foot" data-testid="settings-foot">
      <li v-for="section in foot" :key="section.id">
        <c-nav-row
          :icon="section.icon"
          :label="section.label"
          :current="section.id === current"
          :data-section="section.id"
          @click="emit('select', section.id)"
        />
      </li>
    </ul>
  </nav>
</template>

<style lang="sass" scoped>
.c-settings-nav
  display: flex
  flex-direction: column
  min-height: 0

// the side panels' one head, as «Колекції» and the parameters have it
.c-settings-nav__head
  +panel-head

.c-settings-nav__title
  +panel-title

// the collections panel's insets: 4 px here and a row's own 12 px inside its fill put the icons on the title's 16 px line, 8 px under the head
.c-settings-nav__items,
.c-settings-nav__foot
  display: flex
  flex-direction: column
  gap: space(.5)
  padding: space(2) space(1)

// the list scrolls above the foot; the foot is as tall as its rows and never moves
.c-settings-nav__items_pinned
  flex: 1
  min-height: 0
  overflow-y: auto
  +custom-scroll

// the collections panel's foot form: a hairline over its own rows
.c-settings-nav__foot
  flex: none
  +hairline(top)
</style>
