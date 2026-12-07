<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

import { modeTakesLoras } from '@onart/contracts';

import { useLoraCatalog, useLoraHubView } from '../../../entities/lora/index.ts';
import {
  formatStrength,
  loraStem,
  nudgeStrength,
  parseStrength,
  syncLoras,
  useComposer,
  useDraftStore,
  useRemovals,
} from '../../../features/compose/index.ts';
import { useSettingsNav } from '../../../features/settings-nav/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { arrowOf, isLoopbackHost } from '../../../shared/lib/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CChip, CDivider, CIconButton, CMenu, showToast } from '../../../shared/ui/index.ts';

import type { MenuEntry } from '../../../shared/ui/index.ts';
const t = () => w().web.widgets.cParamsPanel;

/** The value of the menu's last row, which opens the LoRA folder instead of choosing a file. */
const FOLDER_ROW = '__open-folder';
/** The value of the menu's row that leaves for the «LoRA» section's Hugging Face list. */
const FIND_LORA = '__find-lora';

/**
 * The «LoRA» row: the word «LoRA» over the chosen LoRAs, each a chip drawn like the catalog's filter tags that carries its
 * name and strength, and the LoRA icon at the right edge, which opens the multi-choice menu of the catalog (it stays open; a file judged
 * «не підходить» is listed with that word, not hidden; its action group ends with «Знайти LoRA» (a model with a Hugging Face list only: it opens
 * `?settings=loras` on that list for this model) and «Відкрити теку» (the LoRA folder in Explorer)). Rows and chips are named by the
 * catalog's `label`. On a chip a press types the strength, the wheel (only while the chip holds the focus, so the panel scrolls under it otherwise) or ↑ / ↓ step it, the × removes it. With none chosen the row is
 * the word and the icon on one line; a model that takes no LoRAs has no row.
 */
const composer = useComposer();
const draft = useDraftStore();
const { client } = useStudioApi();
const settings = useSettingsNav();
const hubView = useLoraHubView();
const removals = useRemovals();
// the folder opens on the PC only: another device gets no row that cannot work
const onPc = isLoopbackHost(window.location.hostname);

// the one catalog query of the SPA (also read by the prompt's trigger folders and the «LoRA» catalog)
const loras = useLoraCatalog(() =>
  composer.info.value?.supports.loras === true ? composer.info.value.id : undefined,
);

/** The row is drawn while the model and the picked mode take LoRAs; the chosen ones stay in the draft for a mode that takes them again. */
const shown = computed(
  () =>
    composer.info.value !== undefined &&
    modeTakesLoras(composer.info.value, composer.mode.value?.mode),
);

/** What a chip says: the catalog's `label`, the file's stem until the catalog has the file. */
const labelOf = (name: string): string =>
  loras.data.value?.find((entry) => entry.name === name)?.label ?? loraStem(name);

/**
 * The files: those the model can take first, then the rest in the secondary tone with their verdict as the reason, each group by label (uk),
 * so hand-dropped files and Hugging Face downloads sit in one alphabet. The studio refuses no file for a model that takes LoRAs (a file judged
 * «не підходить» goes in with a warning), so every row can be picked.
 */
const loraRows = computed<MenuEntry[]>(() => {
  const byLabel = (one: { label: string }, other: { label: string }): number =>
    one.label.localeCompare(other.label, 'uk');
  const files = loras.data.value ?? [];
  const fits = files.filter((lora) => lora.compatibility === 'compatible').toSorted(byLabel);
  const rest = files.filter((lora) => lora.compatibility !== 'compatible').toSorted(byLabel);
  return [
    ...fits.map((lora) => ({ value: lora.name, label: lora.label })),
    ...rest.map((lora) => ({
      value: lora.name,
      label: lora.label,
      muted: true,
      meta: t().loraVerdict[lora.compatibility as 'incompatible' | 'unknown'],
    })),
  ];
});

const loraEntries = computed<MenuEntry[]>(() => {
  const actions: MenuEntry[] = [
    ...(composer.info.value?.supports.loraHub === true
      ? [{ value: FIND_LORA, label: t().findLora, icon: 'search' as const, action: true }]
      : []),
    ...(onPc
      ? [
          {
            value: FOLDER_ROW,
            label: w().common.openFolder,
            icon: 'folder-open' as const,
            action: true,
          },
        ]
      : []),
  ];
  return [...loraRows.value, ...(actions.length > 0 ? ['sep' as const, ...actions] : [])];
});

const open = ref(false);
const opener = ref<InstanceType<typeof CIconButton> | null>(null);
// the menu is anchored to the icon itself, so Esc and a pick give focus back to it
const anchor = computed<HTMLElement | null>(
  () => (opener.value?.$el as HTMLElement | undefined) ?? null,
);
const chosen = computed(() => draft.loras.map((lora) => lora.name));

function chooseLoras(value: string | readonly string[] | null): void {
  draft.loras = syncLoras(draft.loras, Array.isArray(value) ? (value as string[]) : []);
}

async function onAction(value: string): Promise<void> {
  if (value === FIND_LORA && composer.info.value !== undefined) {
    hubView.showHub(composer.info.value.id);
    // the menu gives focus back to its opener right after this handler returns; settings records the opener when it
    // opens, so wait for that, or Esc would land on the gallery instead of the LoRA icon
    await nextTick();
    settings.open('other', 'loras');
  } else if (value === FOLDER_ROW) {
    try {
      await client.loras.openFolder();
    } catch {
      showToast({ text: w().common.folderNotOpened, failed: true });
    }
  }
}

function nudge(name: string, steps: number): void {
  draft.loras = draft.loras.map((lora) =>
    lora.name === name ? { ...lora, strength: nudgeStrength(lora.strength, steps) } : lora,
  );
}

function setStrength(name: string, text: string): void {
  const strength = parseStrength(text);
  if (strength !== null) {
    draft.loras = draft.loras.map((lora) => (lora.name === name ? { ...lora, strength } : lora));
  }
}

/** The strength's tooltip: the value and how it is changed. */
const strengthHint = (strength: number): string => t().loraStrength(formatStrength(strength));

function onWheel(event: WheelEvent, name: string): void {
  if (!(
    event.currentTarget instanceof Element && event.currentTarget.contains(document.activeElement)
  )) {
    return;
  }
  event.preventDefault();
  nudge(name, event.deltaY < 0 ? 1 : -1);
}

function onKeydown(event: KeyboardEvent, name: string): void {
  const arrow = arrowOf(event);
  if (arrow === 'up' || arrow === 'down') {
    event.preventDefault();
    nudge(name, arrow === 'up' ? 1 : -1);
  }
}
</script>

<template>
  <section v-if="shown" class="c-lora-row" :aria-label="w().common.lora">
    <c-divider class="c-lora-row__line" />
    <span class="c-lora-row__label">{{ w().common.lora }}</span>
    <div
      v-if="draft.loras.length > 0"
      class="c-lora-row__chips"
      data-row-free="an attached chip is a 32 px body with its ✕ nested inside at 24 px"
    >
      <c-chip
        v-for="lora in draft.loras"
        :key="lora.name"
        class="c-lora-row__chip"
        variant="attached"
        tag
        :label="labelOf(lora.name)"
        :meta="formatStrength(lora.strength)"
        :hint="strengthHint(lora.strength)"
        meta-editable
        @meta-change="(text) => setStrength(lora.name, text)"
        @wheel="onWheel($event, lora.name)"
        @keydown="onKeydown($event, lora.name)"
        @remove="removals.removeLora(lora.name, labelOf(lora.name))"
      />
    </div>
    <c-icon-button
      ref="opener"
      class="c-lora-row__open"
      icon="lora"
      :label="w().common.lora"
      @click="open = !open"
    />
    <c-menu
      v-model:open="open"
      mode="multi"
      align="end"
      :anchor="anchor"
      :entries="loraEntries"
      :model-value="chosen"
      @update:model-value="chooseLoras"
      @action="(value) => void onAction(value)"
    />
  </section>
</template>

<style lang="sass" scoped>
// the word and the icon share one 32 px line, the chips wrap under it: the icon never moves as LoRAs come and go. The inset hairline above
// divides this sub-area from the cells, as wide as the content; the text lines up with theirs and the icon ends where the other rows'
// trailing controls end
.c-lora-row
  display: grid
  grid-template-columns: minmax(0, 1fr) auto
  grid-template-areas: 'line line' 'label open' 'chips chips'
  align-items: center
  column-gap: space(2)
  row-gap: space(1)
  min-width: 0
  padding: 0 var(--scroll-pad-end, #{space(4)}) space(2) space(4)

.c-lora-row__line
  grid-area: line
  margin-bottom: space(1)

.c-lora-row__label
  grid-area: label
  +text(label)

.c-lora-row__chips
  display: flex
  grid-area: chips
  flex-wrap: wrap
  gap: space(1)
  min-width: 0

.c-lora-row__open
  grid-area: open
</style>
