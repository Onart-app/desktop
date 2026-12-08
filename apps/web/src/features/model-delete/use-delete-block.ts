import { computed } from 'vue';

import { useActiveDownloads } from '../../entities/downloads/index.ts';
import { useActiveJobs, useLlmTasks } from '../../entities/frame/index.ts';
import { useLlmServer } from '../../entities/llm/index.ts';
import {
  deleteBlock,
  deleteFileBlock,
  downloadingFileKeys,
  downloadingIds,
  helperCallOf,
  runsHelperCall,
} from './delete-words.ts';

import type { DeleteKind } from './delete-words.ts';

/**
 * Why a model's «Видалити» is disabled now (`deleteBlock` over what the page already knows): a queued or running job uses it (a model, or a LoRA its settled parameters name), a call of the assistant
 * runs on it (an «Асистент» file), or a file of it is on the download chain. Null when the button works. Its `file` is the same for one file of a model's «Файли»
 * (`target`, the file's key `target/role/variant`): only that file on the chain, or a job that uses the model while the file is one it loads (`loaded`), disables it.
 */
export function useDeleteBlock() {
  const jobs = useActiveJobs();
  const downloads = useActiveDownloads();
  const tasks = useLlmTasks();
  // the server is asked only while a call runs: the file it holds is the file that call runs on
  const server = useLlmServer(() => tasks.value.some(runsHelperCall));
  const helperCall = computed(() => helperCallOf(tasks.value, server.data.value?.model));
  const busyModels = computed(() => new Set((jobs.data.value ?? []).map((job) => job.model)));
  const busyLoras = computed(
    () =>
      new Set(
        (jobs.data.value ?? []).flatMap((job) => job.settled?.loras.map((one) => one.name) ?? []),
      ),
  );
  const downloading = computed(() => downloadingIds(downloads.data.value?.downloads ?? []));
  const files = computed(() => downloadingFileKeys(downloads.data.value?.downloads ?? []));
  const block = (kind: DeleteKind, id: string): string | null =>
    deleteBlock(kind, id, {
      busyModels: busyModels.value,
      busyLoras: busyLoras.value,
      downloading: downloading.value,
      helperCall: helperCall.value,
    });
  const file = (target: string, key: string, loaded = true): string | null =>
    deleteFileBlock(target, key, { busyModels: busyModels.value, files: files.value }, loaded);
  return Object.assign(block, { file });
}
