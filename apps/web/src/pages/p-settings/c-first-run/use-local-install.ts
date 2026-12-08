import { computed } from 'vue';

import {
  useEngineQueue,
  useEnvironment,
  useHardwareReport,
} from '../../../entities/environment/index.ts';
import { useEnvironmentActions } from '../../../widgets/c-settings-environment/index.ts';
import { enginePartsOf } from './engine-parts.ts';
import { isToFetch, localInstallView } from './local-install-view.ts';
import { useInstallFolder } from './use-install-folder.ts';
import { useStarterAssistant } from './use-starter-assistant.ts';
import { useStarterImage } from './use-starter-image.ts';

import type { PartFact, PartId } from './local-install-view.ts';

/**
 * What the first screen installs, in one place: the four parts' states (ComfyUI and llama.cpp from the engine's status and the
 * press that waits its turn, the first image model and the assistant from their catalogs), what is missing in bytes, the PC's card and
 * free room, and the presses. `install` starts every part still to fetch in one press through the procedures the settings use
 * (`environment.install` for an engine, one at a time: the second waits its turn on the queue; `models.download`; `llm.download`),
 * `retry` starts one part only; `changeFolder` opens the system's folder dialog for the folder the engines and the models go to and
 * writes a pick that holds. Nothing here loads a model. Call it in the window's `setup`, so a download goes on whichever screen he is on.
 */
export function useLocalInstall() {
  const environment = useEnvironment();
  const queue = useEngineQueue();
  const actions = useEnvironmentActions();
  const { summary, facts } = useHardwareReport();
  const image = useStarterImage();
  const assistant = useStarterAssistant();

  const parts = computed<PartFact[]>(() => {
    const status = environment.data.value;
    const models = [
      image.image.value === null ? null : { id: 'image' as const, ...image.image.value },
      assistant.part.value === null ? null : { id: 'assistant' as const, ...assistant.part.value },
    ];
    return [
      ...(status === undefined ? [] : enginePartsOf(status, queue.waiting?.engine ?? null)),
      ...models.filter((one) => one !== null),
    ];
  });

  const folder = useInstallFolder(() => parts.value);

  const view = computed(() =>
    localInstallView({
      folder: folder.facts.value,
      parts: parts.value,
      gpu:
        summary.value?.device == null
          ? null
          : { name: summary.value.device.name, memoryMb: summary.value.budgetMb },
      tier: summary.value?.tier ?? 'unknown',
      thresholdMb: image.thresholdMb.value,
      engineDisk: facts.value?.engineDisk ?? null,
      modelsDisk: facts.value?.modelsDisk ?? null,
    }),
  );

  /** Starts one part: an engine's install (or its retry), a model's download. */
  async function startPart(id: PartId): Promise<void> {
    const kind = parts.value.find((one) => one.id === id)?.state === 'failed' ? 'retry' : 'install';
    if (id === 'comfy' || id === 'llama') {
      await actions.start(kind, id);
    } else if (id === 'image') {
      await image.start();
    } else {
      await assistant.start();
    }
  }

  /** Why the last start of a part was refused, as one line; null when none was (a refusal never goes unsaid). */
  const refusal = computed(
    () =>
      actions.refusals.value.lines[0] ??
      image.refusal.value?.join(', ') ??
      assistant.refusal.value ??
      null,
  );

  /** Starts every part still to fetch, the engines first (one runs at a time; the other waits its turn); a refused start ends the press, so its reason stands. */
  async function install(): Promise<void> {
    if (view.value.install?.disabled === true) {
      return;
    }
    for (const part of parts.value.filter(isToFetch)) {
      await startPart(part.id);
      if (refusal.value !== null) {
        return;
      }
    }
  }

  return { view, install, retry: startPart, refusal, changeFolder: folder.change };
}
