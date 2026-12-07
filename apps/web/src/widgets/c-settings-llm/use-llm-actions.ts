import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { ActEnded, recordAct, samePatch, swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { Refusal } from '../../entities/llm/index.ts';
import type {
  LlmInstalled,
  LlmInstalledList,
  LlmModelOverrides,
  LlmModelOverridesPatch,
  LlmSettingsPatch,
} from '@onart/contracts';

const t = () => w().web.widgets.cSettingsLlm;

/**
 * What `model` runs and samples with now, for the keys of `patch`: a key the user never changed holds the family's value, and the studio
 * drops an override that equals it, so writing these back is what rolls a change of those keys back.
 */
function valuesNow(model: LlmInstalled, patch: LlmModelOverridesPatch): LlmModelOverridesPatch {
  return Object.fromEntries(
    Object.keys(patch).map((key) => [
      key,
      key in model.effective
        ? model.effective[key as keyof LlmInstalled['effective']]
        : (model.overrides[key as keyof LlmModelOverrides] ?? null),
    ]),
  );
}

/**
 * What the «Асистент» section's controls do to the settings: one `settings.set` per change (`commit`; the view follows
 * `settings.changed`, never the answer; the `commit` and the pick of the helper are `entities/llm` `useHelper`'s, shared with the panel's «Асистент» cell),
 * «Спробувати знову», open the model folder, and change one model's own values. The downloads are `use-llm-downloads.ts`.
 */
export function useLlmActions(commit: (patch: LlmSettingsPatch) => Promise<Refusal | null>) {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();

  /** «Спробувати знову»: the studio forgets the failed start and queues a new one. */
  async function restart(): Promise<void> {
    try {
      await client.llm.restart();
    } catch {
      showToast({ text: t().notStarted, failed: true });
    }
  }

  /** The sides of a row that replaced `before` on the model `id`: they swap what the model has now for it (a flip swaps). */
  function overrideFlips(id: string, before: LlmModelOverridesPatch) {
    return swapFlips<LlmModelOverridesPatch>(before, {
      read: async () => {
        const { models } = await queryClient.query(
          orpc.llm.installed.queryOptions({ staleTime: 0 }),
        );
        const model = models.find((one) => one.id === id);
        if (model === undefined) {
          throw new ActEnded();
        }
        return valuesNow(model, before);
      },
      write: async (values) => {
        await client.settings.set({ llm: { local: { models: { [id]: values } } } });
      },
    });
  }

  /**
   * Changes one model's own values (only the keys named), a row of the action history; the studio drops a value that equals the recommended
   * one. Returns the refusal, if any, so the caller can put its control back.
   */
  async function setOverrides(id: string, patch: LlmModelOverridesPatch): Promise<Refusal | null> {
    const listed = queryClient.getQueryData<LlmInstalledList>(
      orpc.llm.installed.key({ type: 'query' }),
    );
    const model = listed?.models.find((one) => one.id === id);
    const before = model === undefined ? undefined : valuesNow(model, patch);
    const refusal = await commit({ local: { models: { [id]: patch } } });
    if (refusal !== null) {
      showToast({ text: t().paramsNotSaved, failed: true });
      void queryClient.invalidateQueries({ queryKey: orpc.llm.installed.key() });
    } else if (before !== undefined && !samePatch(before, patch)) {
      recordAct({
        label: t().paramsChanged,
        mark: 'llm',
        detail: model?.name,
        ...overrideFlips(id, before),
      });
    }
    return refusal;
  }

  /** Opens the folder of the model `id` (or the models' folder) in Explorer. */
  async function openFolder(id?: string): Promise<void> {
    try {
      await client.llm.openFolder(id === undefined ? {} : { id });
    } catch {
      showToast({ text: w().common.folderNotOpened, failed: true });
    }
  }

  return { restart, setOverrides, openFolder };
}
