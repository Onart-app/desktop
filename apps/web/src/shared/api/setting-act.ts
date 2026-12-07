import { useQueryClient } from '@tanstack/vue-query';

import { inversePatch, recordAct, samePatch, swapFlips } from '../lib/index.ts';
import { useStudioApi } from './provide.ts';

import type { SettingsSetInput, SettingsSetResult } from '@onart/contracts';
import type { AbsentValue, ActFlip } from '../lib/index.ts';

/** What a settings change says about itself to the history. */
interface SettingActOptions {
  /** What a leaf of the patch holds when the settings have no value for it: `null` (a record entry goes) unless the key takes none, then its empty word (`''` for a folder); a function answers per path. */
  absent?: AbsentValue;
  /** The patch that puts back `patch` over the settings `current`, for a patch whose rollback is not the old value of each leaf (a record entry that did not exist is removed whole); `inversePatch` when absent. */
  inverse?: (current: unknown, patch: SettingsSetInput) => SettingsSetInput;
}

/** What a change that went through leaves: the studio's answer, and the two sides that roll it back (null when it changed nothing). */
interface SettingChange {
  answer: SettingsSetResult;
  flips: { undo: ActFlip; redo: ActFlip } | null;
}

/**
 * The one door of the user's `settings.set` into the action history. `send(patch)` reads the old values of the patch's
 * keys from the settings query's cache, sends the patch, and answers the studio's answer with the flips of the change: the undo reads
 * what stands then and writes the old values, the redo writes what the undo found (a flip swaps). A refusal is thrown as it is, with
 * nothing recorded. `act(patch, label)` also records the row; a site whose toast carries the undo takes `flips` instead and gives them to
 * `showToast`. The settings that stay out (the ports, the password, the external LLM key, the «Автоматично» switches) never come through here.
 * Call it in `setup`.
 */
export function useSettingActs() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();

  async function send(
    patch: SettingsSetInput,
    options: SettingActOptions = {},
  ): Promise<SettingChange> {
    const before = queryClient.getQueryData(orpc.settings.get.key({ type: 'query' }));
    const answer = await client.settings.set(patch);
    if (before === undefined) {
      return { answer, flips: null };
    }
    const invert =
      options.inverse ??
      ((current: unknown, change: SettingsSetInput) =>
        inversePatch(current, change, options.absent) as SettingsSetInput);
    const old = invert(before, patch);
    if (samePatch(old, patch)) {
      return { answer, flips: null };
    }
    const flips = swapFlips<SettingsSetInput>(old, {
      read: async () =>
        invert(await queryClient.query(orpc.settings.get.queryOptions({ staleTime: 0 })), patch),
      write: async (values) => {
        await client.settings.set(values);
      },
    });
    return { answer, flips };
  }

  async function act(
    patch: SettingsSetInput,
    label: string,
    options: SettingActOptions = {},
  ): Promise<SettingsSetResult> {
    const { answer, flips } = await send(patch, options);
    if (flips !== null) {
      recordAct({ label, mark: 'setting', ...flips });
    }
    return answer;
  }

  return { send, act };
}
