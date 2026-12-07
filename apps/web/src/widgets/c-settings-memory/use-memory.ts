import { w } from '../../shared/i18n/index.ts';
import { useMutation } from '@tanstack/vue-query';
import { computed, reactive, watch } from 'vue';

import { useLlmInstalled } from '../../entities/llm/index.ts';
import { useSettings } from '../../entities/settings/index.ts';
import { useSettingActs, useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useIdleTimes } from './use-idle.ts';
import { usePlaces } from './use-places.ts';

import type { AutoType, HelperLayers } from './memory-view.ts';
import type { PlacePatch } from './use-places.ts';
import type { ComputedRef, Ref } from 'vue';
import type { MemorySettings, Settings } from '@onart/contracts';

/** The pressed values not yet confirmed by the settings: a switch by its type (the idle times keep theirs, `useIdleTimes`). */
interface Drafts {
  auto: Partial<Record<AutoType, boolean>>;
}

/** What an entry of a patch reads when the settings hold none, for the history's undo: a text encoder with no entry computes on the video card, any other entry goes. */
const absentOf = (path: readonly string[]): 'gpu' | null => (path[0] === 'devices' ? 'gpu' : null);

/**
 * The assistant's model with the layer count its header gives and the number «Частково» holds; none while the helper is another server or
 * its model has no count.
 */
function useHelperModel(settings: ComputedRef<Settings | undefined> | Ref<Settings | undefined>) {
  const installed = useLlmInstalled();
  return computed<HelperLayers | undefined>(() => {
    const llm = settings.value?.llm;
    const active = llm?.source === 'studio' ? llm.local?.active : undefined;
    const model = installed.data.value?.models.find((one) => one.id === active);
    return model?.layers === undefined || model.layers === 0
      ? undefined
      : { model: model.id, count: model.layers, set: llm?.local?.models[model.id]?.gpuLayers };
  });
}

/**
 * The state and actions of the «Автоматично завантажувати» part: what the settings hold, the pressed values
 * until they are confirmed, the commits, and the places of the parts (`usePlaces`), a setting of their own. Every change is ONE `settings.set` with only its key; a refusal drops the
 * pressed value (the control goes back) and says «Не збережено». The view follows `settings.changed` (`app/event-cache.ts`):
 * the settings read again clear the pressed values. The switches never load or unload anything (the studio governs the next job).
 */
export function useMemory() {
  const { orpc } = useStudioApi();
  const settings = useSettings();
  const save = useMutation(orpc.settings.set.mutationOptions());
  const acts = useSettingActs();

  /** The stored memory settings; undefined until they arrive (the section is not drawn before: `c-settings-gate`). */
  const stored = computed<MemorySettings | undefined>(() => settings.data.value?.memory);
  const drafts = reactive<Drafts>({ auto: {} });

  // the settings read again hold what the studio kept: a pressed value is over once the stored value matches it, so a
  // pick still on its way (another key's echo arriving first) keeps its own pressed value
  watch(stored, (next) => {
    if (next === undefined) {
      return;
    }
    for (const type of Object.keys(next.autoLoad) as AutoType[]) {
      if (drafts.auto[type] === next.autoLoad[type]) {
        Reflect.deleteProperty(drafts.auto, type);
      }
    }
  });

  /** The switch's value on the screen: the pressed one while it is on its way, else the setting. */
  const isAuto = (type: AutoType): boolean =>
    drafts.auto[type] ?? stored.value?.autoLoad[type] ?? false;

  /** Where each model's text encoder computes now (`settings.devices.textEncoder`). */
  const devices = computed(() => settings.data.value?.devices.textEncoder);

  /**
   * One `settings.set` for a change; a refusal runs `undo` and says so. The idle times enter the action history (`label`); the
   * «Автоматично» switches do not: a rollback of one could load a model by itself.
   */
  async function send(patch: PlacePatch, undo: () => void, label?: string): Promise<void> {
    try {
      await (label === undefined
        ? save.mutateAsync(patch)
        : acts.act(patch, label, { absent: absentOf }));
    } catch {
      undo();
      showToast({ text: w().web.widgets.cSettingsMemory.notSaved, failed: true });
    }
  }

  /** A switch pick: the pressed value shows at once; a pick of the value the setting holds sends nothing. */
  async function pickAuto(type: AutoType, on: boolean): Promise<void> {
    if (on === isAuto(type)) {
      return;
    }
    drafts.auto[type] = on;
    await send({ memory: { autoLoad: { [type]: on } } }, () => {
      Reflect.deleteProperty(drafts.auto, type);
    });
  }

  const { idle, pick: pickIdle } = useIdleTimes(stored, send);
  const places = usePlaces(stored, devices, useHelperModel(settings.data), send);

  return {
    settings,
    stored,
    isAuto,
    idle,
    pickAuto,
    places,
    pickIdle,
  };
}
