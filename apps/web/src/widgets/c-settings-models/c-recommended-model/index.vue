<script setup lang="ts">
import { computed } from 'vue';

import { rowSlot, useDiffusionCatalog, failureOf } from '../../../entities/diffusion/index.ts';
import {
  groupWords,
  starterCaption,
  starterNote,
  starterProgress,
  useModelDownloadsStore,
  useModelFiles,
} from '../../../entities/model-files/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { licenseCells, licenseFact } from '../../../shared/lib/index.ts';
import { CDivider, CStarterRow } from '../../../shared/ui/index.ts';
import { useModelActions } from '../use-model-actions.ts';

import type { DoorState } from '../../../shared/lib/index.ts';

/**
 * `<c-recommended-model :phone="phone" :door="door" />` — the image model the studio offers first for this PC, as a starter row (`c-starter-row`): its name, what it is («Зображення | з VAE і текстовим енкодером»),
 * its licence icon and the catalog's own download button with the size still to fetch; a press queues the model whole (`models.download` with its id: the weights, the text encoder and the VAE) and the row says it is installed once every part is here.
 * The pick is the catalog row marked `suggested` in the studio's first page: the catalog's own starter where it can run here, else the first row, in its rank, whose files fit the GPU, so no name is written here; with no GPU reading, or
 * nothing that runs, the row is not drawn. When the pick is not the catalog's starter its name says so in a tooltip. Another device than this PC acts by the `door` of the right «Моделі», as the catalog's buttons do. A refusal of the download stands
 * under the row as one fact line, and a hairline closes the block. The first-run window's «Моделі» screen places it.
 */
const props = defineProps<{
  /** Another device than this PC. */
  phone: boolean;
  /** The door of the right «Моделі» for a device that is not this PC. */
  door?: DoorState | undefined;
}>();

const catalog = useDiffusionCatalog(() => ({
  sort: 'popular',
  filters: {},
  installed: false,
  narrow: '',
  search: null,
}));
const entry = computed(() => catalog.data.value?.pages[0]?.items.find((one) => one.suggested));

const downloads = useModelDownloadsStore();
// the file listing reads every model root: it is read only while a download is on, as the catalog does
const watching = computed(
  () => entry.value?.installed === 'downloading' || Object.keys(downloads.run).length > 0,
);
const files = useModelFiles(watching);
const actions = useModelActions(() => files.data.value);

const state = computed(() => {
  const one = entry.value;
  if (one === undefined) {
    return null;
  }
  const word = groupWords(files.data.value ?? [], { failures: downloads.failures }).get(one.id);
  return rowSlot(
    one,
    { word: word ?? null, failure: failureOf(downloads.failures, one.id) },
    props,
  );
});
const progress = computed(() =>
  starterProgress(files.data.value?.find((target) => target.id === entry.value?.id)),
);
const license = computed(() => {
  const one = entry.value?.license;
  return one === undefined
    ? null
    : (licenseCells(licenseFact(one.name, one.commercial, one.url), 0)[0]?.hint ?? null);
});
const refusal = computed(() => actions.refusal.value?.join(', ') ?? null);
</script>

<template>
  <div v-if="entry !== undefined && state !== null" data-testid="recommended-model">
    <c-starter-row
      tile="orange"
      icon="image"
      :title="entry.label"
      :facts="w().web.pages.pSettings.firstRun.starter.imageFacts"
      :license="license"
      :hint="entry.starter === true ? undefined : w().web.pages.pSettings.firstRun.starter.replaced"
      :state="state"
      :caption="starterCaption(state, state.size ?? '')"
      :progress="progress"
      :note="starterNote(progress)"
      :refusal="refusal"
      test-prefix="recommended-model"
      @download="() => void actions.downloadModels([entry?.id ?? ''])"
      @cancel="() => void actions.stop(entry?.id ?? '')"
    />
    <c-divider />
  </div>
</template>
