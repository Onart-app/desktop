import { computed, watch } from 'vue';

import {
  llmCard,
  llmStarterProgress,
  starterRepo,
  starterToChoose,
  useLlmDownloadsStore,
  useLlmHubList,
  useLlmInstalled,
} from '../../../entities/llm/index.ts';
import { useModelsDoor, useSettings } from '../../../entities/settings/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { fitReading, isLoopbackHost, licenseCells, licenseOf } from '../../../shared/lib/index.ts';
import { useLlmDownloads } from '../../../widgets/c-settings-llm/index.ts';

import type { SlotView } from '../../../shared/lib/index.ts';
import type { StarterProgress } from '../../../shared/ui/index.ts';

/** What the models screen draws of the assistant's starter row. */
interface StarterAssistant {
  /** The repo's name as the list shows it. */
  title: string;
  state: SlotView;
  size: string;
  license: string | null;
  progress: StarterProgress | null;
}

/**
 * The first run's assistant starter: the first repo of the studio's shortlist whose recommended quant runs on this PC (`starterRepo`), worded as the catalog's own card (`llmCard`), with
 * what a press does (`download` queues the recommended quant, its projector follows on its own; `cancel` stops it) and its refusal. When that download lands and no assistant is chosen
 * yet, it becomes the chosen one: a choice only, nothing is loaded. Called by the window itself, not by the screen, so the choice is made whichever step the user is on when the file lands.
 */
export function useStarterAssistant() {
  const { client } = useStudioApi();
  const phone = !isLoopbackHost(window.location.hostname);
  const door = useModelsDoor();
  const downloads = useLlmDownloads();
  const notes = useLlmDownloadsStore();

  const list = useLlmHubList(() => ({
    search: null,
    sort: 'recommended',
    filters: {},
    installed: false,
    narrow: '',
  }));
  const first = computed(() => list.data.value?.pages[0]);
  const repo = computed(() => starterRepo(first.value?.items ?? []));
  const reading = computed(() =>
    first.value === undefined ? { gpuTotalMb: null, ramMb: null } : fitReading(first.value),
  );
  const card = computed(() =>
    repo.value === undefined
      ? null
      : llmCard(repo.value, { failures: notes.failures, phone, door: door.value }, reading.value),
  );

  const row = computed<StarterAssistant | null>(() => {
    const one = repo.value;
    const shown = card.value;
    if (one === undefined || shown === null) {
      return null;
    }
    return {
      title: shown.name,
      state: {
        word: shown.word,
        title: shown.hint,
        action: shown.action,
        label: shown.label,
        running: shown.running,
        refused: shown.refused,
      },
      size: shown.size,
      license: licenseCells(licenseOf(one.license, one.licenseClass), 0)[0]?.hint ?? null,
      progress: llmStarterProgress(one),
    };
  });

  // a press is the user's; what lands after it is chosen once, so a model he picked meanwhile is never replaced
  let pressed = false;
  const installed = useLlmInstalled();
  const settings = useSettings();
  const toChoose = computed(() =>
    repo.value === undefined
      ? null
      : starterToChoose(
          repo.value,
          installed.data.value?.models ?? [],
          settings.data.value?.llm ?? {},
        ),
  );
  watch(toChoose, (id) => {
    if (pressed && id !== null) {
      pressed = false;
      // the studio's own model answers from now on: with no assistant chosen there is no server's choice to keep
      void client.settings.set({ llm: { source: 'studio', local: { active: id } } });
    }
  });

  async function download(): Promise<void> {
    const path = repo.value?.recommended?.path;
    if (repo.value === undefined || path === undefined) {
      return;
    }
    pressed = true;
    await downloads.download(repo.value.repo, path);
  }

  async function cancel(): Promise<void> {
    const path = repo.value?.recommended?.path;
    if (repo.value !== undefined && path !== undefined) {
      pressed = false;
      await downloads.cancel(repo.value.repo, path);
    }
  }

  return { row, refusal: downloads.refusal, download, cancel };
}
