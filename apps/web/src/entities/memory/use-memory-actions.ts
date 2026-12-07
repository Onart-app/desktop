import { ref } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { isEngineMissingError } from '../../shared/lib/index.ts';
import { showToast, toastEngineMissing } from '../../shared/ui/index.ts';
import { engineRefusalToast } from './engine-panel.ts';
import {
  actFailed,
  autoLoadWord,
  nothingToCancel,
  partTargets,
  toastRefusal,
} from './memory-acts.ts';
import { useMemoryWindowStore } from './memory-window.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { EngineAct } from './engine-panel.ts';
import type {
  LoadType,
  MemoryActResult,
  MemoryPart,
  MemoryPartKey,
  MemoryPlacement,
  MemoryTarget,
} from '@onart/contracts';

/** Says why the engine act was refused: no engine installed offers the way to download it, any other refusal is its plain line. */
function toastEngineRefusal(act: EngineAct, error: unknown): void {
  if (isEngineMissingError(error)) {
    toastEngineMissing();
  } else {
    showToast(engineRefusalToast(act, error));
  }
}

/** Stores `to` as the place of every part (`settings.set`, PC-only); a refusal says «Не збережено» and answers false. */
async function storePlaces(
  client: StudioClient,
  parts: readonly MemoryPart[],
  to: MemoryPlacement,
): Promise<boolean> {
  try {
    await client.settings.set({
      memory: { places: Object.fromEntries(parts.map((part) => [part.key, to])) },
    });
    return true;
  } catch {
    showToast({ text: w().web.entities.memory.acts.notSaved, failed: true });
    return false;
  }
}

/**
 * The memory window's and the messages' acts over `memory.load`, `memory.unload` and `memory.cancel`: one
 * load per call (the lane takes it after the running job), a refusal is a toast (the file, the engine; the room too unless the window is open and its row says it), a
 * failure is one plain line; the engine panel's start and stop are `engine`. Nothing here reads the state: the window's rows and `memory.changed` show what happens.
 */
export function useMemoryActions() {
  const { client } = useStudioApi();
  const memoryWindow = useMemoryWindowStore();
  /** The engine start or stop of ours in flight: the panel draws the act in progress while the call waits its turn on the lane. */
  const engineCalling = ref<EngineAct | null>(null);

  /**
   * Sends one act and toasts what it refused, as a plain line (`toastRefusal`: a lack of room is left out while the window is open, since
   * the row says it in its lasting line and offers the way out in its trailing slot). A studio error is one line and the act
   * answers null.
   */
  async function act(run: () => Promise<MemoryActResult>): Promise<MemoryActResult | null> {
    try {
      const result = await run();
      toastRefusal(result);
      memoryWindow.noteAct();
      return result;
    } catch {
      showToast({ text: actFailed(), failed: true });
      return null;
    }
  }

  /**
   * Loads the parts. Without `to` each part goes where it is meant to (its own place, else its group's, «Авто» by
   * default); with `to` a part already held is moved there, once, and nothing is stored.
   */
  function load(targets: MemoryTarget[], to?: MemoryPlacement) {
    return act(() => client.memory.load(to === undefined ? { targets } : { targets, to }));
  }

  /** Loads the given parts (a row, the foot's «Потрібне в памʼять») as their groups say, or at `to`; none is no call. */
  function loadParts(keys: readonly MemoryPartKey[], to?: MemoryPlacement) {
    return keys.length === 0 ? Promise.resolve(null) : load(partTargets(keys), to);
  }

  /**
   * A pick of «Авто», «VRAM» or «RAM» on a row: when `store` (the PC), it stores the place of every part of the
   * row, and only that: the group's switch is another setting and stays. A part the row holds moves there now; a part out of memory
   * loads nothing (the memory button does). A refusal of the setting says «Не збережено» and acts on nothing.
   */
  async function place(
    parts: readonly MemoryPart[],
    to: MemoryPlacement,
    store: boolean,
  ): Promise<void> {
    if (store && !(await storePlaces(client, parts, to))) {
      return;
    }
    const held = parts.filter((part) => part.state === 'loaded').map((part) => part.key);
    await loadParts(held, to);
  }

  /** Unloads the parts out of memory (`to` `ram` is the old «Перемістити в RAM», an alias of a load to RAM); `all` is «Усе з памʼяті». */
  function unload(targets: MemoryTarget[] | 'all', to: 'ram' | 'none' = 'none') {
    return act(() => client.memory.unload({ targets, to }));
  }

  /** Stops one part's queued or running load. */
  async function cancel(key: MemoryPartKey): Promise<void> {
    try {
      const { cancelled } = await client.memory.cancel({ key });
      if (!cancelled) {
        showToast({ text: nothingToCancel() });
      }
      memoryWindow.noteAct();
    } catch {
      showToast({ text: w().web.entities.memory.acts.cancelFailed, failed: true });
    }
  }

  /** Writes the «Автоматично» switch of a type (the same `settings.set` as «Застосунок» › «Автоматично завантажувати») and has the window read the memory again. */
  async function writeAutoLoad(type: LoadType, on: boolean): Promise<void> {
    await client.settings.set({ memory: { autoLoad: { [type]: on } } });
    memoryWindow.noteAct();
  }

  /**
   * Flips the «Автоматично» switch of a type, `title` being the group's name: the press answers with a toast, «Моделі зображень: вручну» with «Скасувати»,
   * which is also a row of the action history, because it changes what goes to the GPU. A refusal says «Не збережено».
   */
  async function setAutoLoad(type: LoadType, on: boolean, title: string): Promise<void> {
    try {
      await writeAutoLoad(type, on);
    } catch {
      showToast({ text: w().web.entities.memory.acts.notSaved, failed: true });
      return;
    }
    showToast({
      text: autoLoadWord(title, on),
      mark: 'memory',
      undo: () => writeAutoLoad(type, !on),
      redo: () => writeAutoLoad(type, on),
    });
  }

  /**
   * Starts the engine process with no job (`system.startEngine`, loads no model) or stops it (`system.stopEngine`, whoever started
   * it). A refusal (a job runs) is a toast from its code; no engine installed is `toastEngineMissing`, with its way out.
   */
  async function engine(act: EngineAct): Promise<void> {
    if (engineCalling.value !== null) {
      return;
    }
    engineCalling.value = act;
    try {
      await (act === 'start' ? client.system.startEngine() : client.system.stopEngine());
    } catch (error) {
      toastEngineRefusal(act, error);
    } finally {
      engineCalling.value = null;
      memoryWindow.noteAct();
    }
  }

  return { load, loadParts, place, unload, cancel, setAutoLoad, engine, engineCalling };
}
