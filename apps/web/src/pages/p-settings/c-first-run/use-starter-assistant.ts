import { computed } from 'vue';

import {
  llmCard,
  llmStarterProgress,
  starterRepo,
  useLlmDownloadsStore,
  useLlmHubList,
  useStarterAsk,
} from '../../../entities/llm/index.ts';
import { useModelsDoor } from '../../../entities/settings/index.ts';
import { fitReading } from '../../../shared/lib/index.ts';
import { useLlmDownloads } from '../../../widgets/c-settings-llm/index.ts';

import type { PartState } from './local-install-view.ts';

/** What the first run reads of the assistant it offers first. */
interface StarterAssistant {
  /** The repo's name as the list shows it. */
  name: string;
  /** What the recommended quant weighs, bytes. */
  bytes: number;
  state: PartState;
  /** How far its download is, 0 to 1. */
  fraction: number;
}

/**
 * The first run's assistant starter: the first repo of the studio's shortlist whose recommended quant runs on this PC (`starterRepo`), worded as the catalog's own card (`llmCard`), with
 * what a press does (`start` queues the recommended quant, its projector follows on its own, and asks the app to choose it when the file lands: `app/starter-assistant-watch.ts`) and its refusal.
 * Called by the window itself, not by the screen, so the download goes on whichever step the user is on.
 */
export function useStarterAssistant() {
  const ask = useStarterAsk();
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
  // the window stands on this PC alone, so the card is the PC's
  const card = computed(() =>
    repo.value === undefined
      ? null
      : llmCard(
          repo.value,
          { failures: notes.failures, phone: false, door: door.value },
          reading.value,
        ),
  );

  const part = computed<StarterAssistant | null>(() => {
    const one = repo.value;
    const shown = card.value;
    const bytes = one?.recommended?.bytes;
    if (one === undefined || shown === null || bytes === undefined) {
      return null;
    }
    const progress = llmStarterProgress(one);
    let state: PartState = 'missing';
    if (shown.action === 'installed') {
      state = 'installed';
    } else if (shown.running) {
      state = progress === null ? 'queued' : 'running';
    } else if (shown.word !== null) {
      state = 'failed';
    }
    return { name: shown.name, bytes, state, fraction: progress?.fraction ?? 0 };
  });

  async function start(): Promise<void> {
    const path = repo.value?.recommended?.path;
    if (repo.value === undefined || path === undefined) {
      return;
    }
    // a press is the user's; the app chooses the file once it lands, whether or not this window is still open
    ask.asked = true;
    await downloads.download(repo.value.repo, path);
  }

  return { part, refusal: downloads.refusal, start };
}
