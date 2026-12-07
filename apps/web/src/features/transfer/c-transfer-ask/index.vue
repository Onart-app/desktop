<script setup lang="ts">
import { computed, reactive } from 'vue';

import { f, w } from '../../../shared/i18n/index.ts';
import { shellBridge } from '../../../shared/lib/index.ts';
import {
  CButton,
  CColorTile,
  CDivider,
  CFacts,
  CField,
  CIcon,
  CNoteLine,
  CPageRow,
  CPopover,
  CSwitchRow,
  CTooltip,
} from '../../../shared/ui/index.ts';
import { exportFoot, importFoot, settingsImportRows } from '../transfer-view.ts';

import type { Ask } from '../transfer-ask.ts';
import type { TransferWorkspace, WorkspaceColor, WorkspaceId } from '@onart/contracts';

/**
 * `<c-transfer-ask :ask :workspaces :ready @confirm @close />` — the small window under one of the four buttons of «Перенести на інший ПК». An export of the settings asks whether the keys go too (off); an
 * export of the gallery which workspaces go (all ticked); an import first asks for the file's path where there is no app dialog («Далі»), then shows what the file would do: the settings it replaces and each library's
 * new items, or the workspaces it adds (one with a namesake here says so) and the room they need. In a browser tab an export also takes the folder as a typed path (empty: Downloads). The one primary button acts
 * and is disabled for want of a choice (`ready`). The parent holds the state (`ask`) and the acts.
 */
const props = defineProps<{
  ask: Ask;
  /** The workspaces an export offers. */
  workspaces: readonly TransferWorkspace[];
  /** The main button can act now. */
  ready: boolean;
}>();
const emit = defineEmits<{ confirm: []; close: [] }>();

const words = () => w().web.features.transfer;
const open = computed({
  get: () => true,
  set: (now: boolean) => {
    if (!now) {
      emit('close');
    }
  },
});

/** The ask as the fields write into it (the parent owns it; the fields are its drafts). */
const draft = computed(() => props.ask);
const isExport = computed(() => props.ask.kind.startsWith('export'));
const isGallery = computed(() => props.ask.kind.endsWith('gallery'));
const reading = computed(
  () => !isExport.value && props.ask.settings === null && props.ask.gallery === null,
);
const typed = computed(() => shellBridge() === undefined);
const titles = computed(() => ({
  'export-settings': words().exportSettings,
  'export-gallery': words().exportGallery,
  'import-settings': words().importSettings,
  'import-gallery': words().importGallery,
}));

/** The workspaces the ask lists: those an export offers, or those the file holds (each says whether its name is taken here). */
const choices = computed(() =>
  props.ask.gallery === null
    ? props.workspaces.map((one) => ({ ...one, nameTaken: false }))
    : props.ask.gallery.workspaces,
);
const allTicked = computed(
  () => choices.value.length > 0 && choices.value.every((one) => props.ask.ticked.has(one.id)),
);
const someTicked = computed(() => props.ask.ticked.size > 0);

function toggle(id: WorkspaceId): void {
  if (props.ask.ticked.has(id)) {
    props.ask.ticked.delete(id);
  } else {
    props.ask.ticked.add(id);
  }
}
function toggleAll(): void {
  for (const one of choices.value) {
    if (allTicked.value) {
      props.ask.ticked.delete(one.id);
    } else {
      props.ask.ticked.add(one.id);
    }
  }
}

const hint = computed(() => {
  if (isExport.value) {
    return [isGallery.value ? words().ask.galleryHint : words().ask.settingsHint];
  }
  const manifest = props.ask.settings?.manifest ?? props.ask.gallery?.manifest;
  const name = props.ask.file.split('\\').at(-1) ?? '';
  return manifest === undefined
    ? []
    : [name, ...(manifest.pc === '' ? [] : [words().ask.fromPc(manifest.pc)])];
});
const rows = computed(() =>
  props.ask.settings === null ? [] : settingsImportRows(props.ask.settings),
);
const foot = computed(() => {
  if (isExport.value) {
    return exportFoot(props.workspaces, props.ask.ticked);
  }
  return props.ask.gallery === null
    ? null
    : (importFoot(props.ask.gallery, props.ask.ticked)?.parts ?? null);
});
const actWord = computed(() =>
  reading.value ? words().next : isExport.value ? words().exportAct : words().importAct,
);
const colorOf = (one: TransferWorkspace): WorkspaceColor => (one.color ?? 'grey') as WorkspaceColor;
/** The mark of each workspace that has a namesake here: the tooltips' targets. */
const takenEls = reactive<Record<string, HTMLElement | null>>({});
</script>

<template>
  <c-popover
    v-model:open="open"
    :anchor="ask.anchor"
    :label="titles[ask.kind]"
    :width="440"
    data-testid="transfer-ask"
  >
    <div class="c-transfer-ask">
      <div class="c-transfer-ask__head">
        <span class="c-transfer-ask__title">{{ titles[ask.kind] }}</span>
        <c-facts v-if="hint.length > 0" class="c-transfer-ask__hint" :parts="hint" wrap />
      </div>
      <c-divider />

      <c-page-row v-if="reading" :cells="1">
        <c-field
          v-model="draft.file"
          cell
          :label="words().ask.file"
          :placeholder="words().ask.filePlaceholder"
          data-popover-initial
          data-testid="transfer-file"
          @keydown.enter="emit('confirm')"
        />
      </c-page-row>

      <c-switch-row
        v-else-if="ask.kind === 'export-settings'"
        v-model="draft.secrets"
        :title="words().ask.secrets"
        :description="words().ask.secretsHint"
        test-id="transfer-secrets"
      />

      <template v-else-if="isGallery">
        <button
          type="button"
          class="c-transfer-ask__row"
          role="checkbox"
          :aria-checked="allTicked ? true : someTicked ? 'mixed' : false"
          data-testid="transfer-all"
          @click="toggleAll"
        >
          <span
            class="c-transfer-ask__tick"
            :class="{ 'c-transfer-ask__tick_on': someTicked }"
            aria-hidden="true"
          >
            <c-icon v-if="someTicked" :name="allTicked ? 'check' : 'subtract'" />
          </span>
          <span class="c-transfer-ask__name c-transfer-ask__name_all">{{
            words().ask.allWorkspaces
          }}</span>
        </button>
        <c-divider />
        <button
          v-for="one in choices"
          :key="one.id"
          type="button"
          class="c-transfer-ask__row"
          role="checkbox"
          :aria-checked="ask.ticked.has(one.id)"
          data-testid="transfer-workspace"
          @click="toggle(one.id)"
        >
          <span
            class="c-transfer-ask__tick"
            :class="{ 'c-transfer-ask__tick_on': ask.ticked.has(one.id) }"
            aria-hidden="true"
          >
            <c-icon v-if="ask.ticked.has(one.id)" name="check" />
          </span>
          <c-color-tile :color="colorOf(one)" />
          <span class="c-transfer-ask__name">{{ one.name }}</span>
          <span
            v-if="one.nameTaken"
            :ref="(el) => (takenEls[one.id] = el as HTMLElement | null)"
            class="c-transfer-ask__meta"
            data-testid="transfer-taken"
          >
            {{ words().ask.taken }}
            <c-tooltip :target="takenEls[one.id] ?? null" :text="words().ask.takenHint" />
          </span>
          <span class="c-transfer-ask__meta">{{ words().gallery.frames(one.frames) }}</span>
          <span class="c-transfer-ask__size">{{ f().gb(one.bytes) }}</span>
        </button>
      </template>

      <template v-else>
        <div
          v-for="row in rows"
          :key="row.key"
          class="c-transfer-ask__plain"
          data-testid="transfer-import-row"
        >
          <span class="c-transfer-ask__name">{{ row.title }}</span>
          <span class="c-transfer-ask__meta">{{ row.hint }}</span>
          <c-note-line
            v-if="row.names.length > 0"
            class="c-transfer-ask__names"
            :parts="row.names"
          />
        </div>
      </template>

      <c-page-row v-if="typed && isExport" :cells="1">
        <c-field
          v-model="draft.folder"
          cell
          :label="words().ask.folder"
          :placeholder="words().ask.folderDefault"
          data-testid="transfer-folder"
        />
      </c-page-row>

      <c-divider />
      <div class="c-transfer-ask__foot">
        <c-facts v-if="foot !== null" class="c-transfer-ask__sum" :parts="foot" wrap />
        <span v-else />
        <c-button
          compact
          :disabled="!ready"
          :busy="ask.busy"
          data-testid="transfer-confirm"
          @click="emit('confirm')"
        >
          <c-icon :name="isExport ? 'save' : 'imported'" />{{ actWord }}
        </c-button>
      </div>
    </div>
  </c-popover>
</template>

<style lang="sass" scoped>
// the head, the choice, the foot with the one primary button; every block stands on the page's insets, a hairline between
.c-transfer-ask
  display: flex
  flex-direction: column
  +top-bar-popover

.c-transfer-ask__head
  display: flex
  flex-direction: column
  +page-padding

.c-transfer-ask__title
  +text(value)

.c-transfer-ask__hint
  +text(hint)

// a workspace's row: the tick, the tile, the name, its facts and its weight at the right edge
.c-transfer-ask__row
  display: flex
  align-items: center
  gap: space(3)
  width: 100%
  min-height: size(control-sm)
  text-align: left
  +page-padding
  +hover-layer

.c-transfer-ask__plain
  display: grid
  grid-template-columns: minmax(0, 1fr) auto
  align-items: center
  gap: space(1) space(3)
  min-height: size(control-sm)
  +page-padding

.c-transfer-ask__names
  grid-column: 1 / -1

// the tick: an empty circle; the ticked one is the accent with its check (as the disk list's)
.c-transfer-ask__tick
  display: grid
  flex: none
  place-items: center
  width: size(icon)
  height: size(icon)
  border: size(ring) solid icon-ink(3)
  border-radius: radius(round)
  box-sizing: border-box

.c-transfer-ask__tick_on
  border-color: transparent
  background: accent()
  color: on-light()

.c-transfer-ask__name
  flex: 1
  min-width: 0
  +text(body)
  +truncate

.c-transfer-ask__name_all
  +text(value)

.c-transfer-ask__meta
  flex: none
  +text(hint)

.c-transfer-ask__size
  flex: none
  min-width: size(icon-lg)
  text-align: right
  +text(label)

.c-transfer-ask__foot
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  +page-padding

.c-transfer-ask__sum
  +text(label)
</style>
