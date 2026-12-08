import { w } from '../../shared/i18n/index.ts';
import { useSettingActs } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { settingsRefusalOf } from './refusal.ts';

import type { Refusal } from './refusal.ts';
import type { LlmInstalled, LlmSettingsPatch } from '@onart/contracts';

/** What a key of the «Асистент» settings holds when it was never set: the source `external`, the rest an empty word (which forgets the key). */
const emptyWord = (path: readonly string[]): string => (path.at(-1) === 'source' ? 'external' : '');

/**
 * What picks the prompt helper: one `settings.set` per change (`commit`; the view follows `settings.changed`, never the
 * answer). `choose` makes an installed model the helper; the toast names it («LLM: Gemma 4 E4B»)
 * and its [Скасувати] puts the source and the active model back as they were. The parameters panel's «Асистент» cell is the one place the helper is picked: its
 * switch «Інший сервер» writes the source (`connect`, `disconnect`), its list the active model (`choose`) or, with the switch on, the server's model (`pickServerModel`).
 */
export function useHelperChoice() {
  const acts = useSettingActs();

  /**
   * Sends one patch of the «Асистент» settings; null when it went through, else the kind of refusal. With a `label` it is a row of the action
   * history (the key never is: it stays out, it has its own «Скасувати»).
   */
  async function commit(patch: LlmSettingsPatch, label?: string): Promise<Refusal | null> {
    try {
      await (label === undefined
        ? acts.send({ llm: patch })
        : acts.act({ llm: patch }, label, { absent: emptyWord }));
      return null;
    } catch (error) {
      return settingsRefusalOf(error);
    }
  }

  /**
   * Sends `patch` through the action history and toasts `text` with its «Скасувати» (the source and the active model go back as they
   * were; `''` is a model never picked, `external` the source of a studio that does not know it), or «Модель не змінено» when it was refused.
   */
  async function change(patch: LlmSettingsPatch, text: string): Promise<void> {
    try {
      const { flips } = await acts.send({ llm: patch }, { absent: emptyWord });
      showToast(flips === null ? { text } : { text, mark: 'llm' as const, ...flips });
    } catch {
      showToast({ text: w().web.entities.llm.helperChoice.notChanged, failed: true });
    }
  }

  /** Makes `model` the helper (source studio). */
  const pick = (model: LlmInstalled): Promise<void> =>
    change(
      { source: 'studio', local: { active: model.id } },
      w().web.entities.llm.helperChoice.picked(model.name),
    );

  /** Makes the other server the helper (the studio stops its own): the cell's switch «Інший сервер» on. */
  const connect = (): Promise<void> =>
    change({ source: 'external' }, w().web.entities.llm.helperChoice.external);

  /** Picks the installed model `id` of a list of `models`; an id that is in none does nothing. */
  async function choose(id: string, models: readonly LlmInstalled[]): Promise<void> {
    const model = models.find((one) => one.id === id);
    if (model !== undefined) {
      await pick(model);
    }
  }

  /** Gives the helper back to the studio's own active model (`source: studio`): the cell's switch «Інший сервер» off. */
  const disconnect = (): Promise<void> =>
    change({ source: 'studio' }, w().web.entities.llm.helperChoice.studio);

  /** Makes `id` the model the other server answers with (`llm.model` only); [Скасувати] puts the stored one back (an empty `model` forgets it). */
  async function pickServerModel(id: string): Promise<void> {
    await change({ model: id }, w().web.entities.llm.helperChoice.picked(id));
  }

  /** Puts the assistant on the connected server `id` (`llm.active`); [Скасувати] puts it back on the one it ran on. */
  async function useServer(id: string, host: string): Promise<void> {
    await change({ active: id }, w().web.entities.llm.helperChoice.picked(host));
  }

  return { commit, choose, connect, disconnect, pickServerModel, useServer };
}
