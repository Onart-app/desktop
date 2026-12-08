import { computed } from 'vue';

import { failureOf, rowSlot, useDiffusionCatalog } from '../../../entities/diffusion/index.ts';
import {
  groupWords,
  starterProgress,
  useModelDownloadsStore,
  useModelFiles,
} from '../../../entities/model-files/index.ts';
import { useModelActions } from '../../../widgets/c-settings-models/index.ts';

import type { PartState } from './local-install-view.ts';

/** What the first run reads of the image model it offers first. */
interface StarterImage {
  /** The catalog's name for it. */
  name: string;
  /** What the model weighs whole, bytes. */
  bytes: number;
  state: PartState;
  /** How far its download is, 0 to 1. */
  fraction: number;
}

/**
 * The first image model the studio offers for this PC: the catalog row marked `suggested` in the studio's first page (the catalog's own starter where it runs here, else the
 * first row in its rank whose files fit the GPU), so no name is written here; nothing is offered with no GPU reading or nothing that runs. `state` and `fraction` follow the
 * download, `start` queues the model whole (`models.download`: the weights, the text encoder and the VAE), `refusal` is why it did not start. `thresholdMb` is what the
 * smallest model of that page needs of the card: the line a card below it does not meet.
 */
export function useStarterImage() {
  const catalog = useDiffusionCatalog(() => ({
    sort: 'popular',
    filters: {},
    installed: false,
    narrow: '',
    search: null,
  }));
  const items = computed(() => catalog.data.value?.pages[0]?.items ?? []);
  const entry = computed(() => items.value.find((one) => one.suggested));

  const downloads = useModelDownloadsStore();
  // the file listing reads every model root: it is read only while a download is on, as the catalog does
  const watching = computed(
    () => entry.value?.installed === 'downloading' || Object.keys(downloads.run).length > 0,
  );
  const files = useModelFiles(watching);
  const actions = useModelActions(() => files.data.value);

  const slot = computed(() => {
    const one = entry.value;
    if (one === undefined) {
      return null;
    }
    const word = groupWords(files.data.value ?? [], { failures: downloads.failures }).get(one.id);
    return rowSlot(
      one,
      { word: word ?? null, failure: failureOf(downloads.failures, one.id) },
      { phone: false },
    );
  });
  const progress = computed(() =>
    starterProgress(files.data.value?.find((target) => target.id === entry.value?.id)),
  );

  const image = computed<StarterImage | null>(() => {
    const one = entry.value;
    const shown = slot.value;
    if (one === undefined || shown === null) {
      return null;
    }
    let state: PartState = 'missing';
    if (shown.action === 'installed') {
      state = 'installed';
    } else if (shown.running) {
      state = progress.value === null ? 'queued' : 'running';
    } else if (shown.word !== null) {
      state = 'failed';
    }
    return {
      name: one.label,
      bytes: one.bytes,
      state,
      fraction: progress.value?.fraction ?? 0,
    };
  });

  const thresholdMb = computed(() => {
    const needs = items.value
      .filter((one) => one.unbuilt === undefined && one.needMb !== undefined && one.needMb > 0)
      .map((one) => one.needMb ?? 0);
    return needs.length === 0 ? null : Math.min(...needs);
  });

  /** Queues the model whole. */
  async function start(): Promise<void> {
    if (entry.value !== undefined) {
      await actions.downloadModels([entry.value.id]);
    }
  }

  return { image, thresholdMb, start, refusal: actions.refusal };
}
