import { reactive, watch } from 'vue';

import { paramPatch } from '../../entities/diffusion/index.ts';
import { useDelayedCommit } from '../../shared/lib/index.ts';

import type { ParamKey, ParamRows, ParamSlider } from '../../entities/diffusion/index.ts';
import type { ModelParamsPatch } from '@onart/contracts';
import type { ParamsRefusal } from './use-model-params.ts';

/** Every slider of the tab, in the order they stand. */
const slidersOf = (rows: ParamRows | null): ParamSlider[] =>
  rows === null
    ? []
    : [
        rows.cfg,
        ...rows.profiles.flatMap((one) =>
          one.longSide === null ? [one.steps] : [one.steps, one.longSide],
        ),
      ];

/**
 * The drafts of the «Параметри» sliders: a slider shows its own draft while the user moves it, and the value is committed through
 * `commit` with only that key after the last move (a refusal puts the slider back on the value in force; a move still waiting when the card closes is sent,
 * not dropped). A draft follows the value in force when it changes elsewhere (another tab, the CLI) or is settled by the studio, unless the user is moving it.
 * `rows` is what the tab reads now.
 */
export function useParamDrafts(
  rows: () => ParamRows | null,
  commit: (patch: ModelParamsPatch) => Promise<ParamsRefusal | null>,
) {
  const drafts = reactive<Record<string, number>>({});
  const inForce = (key: ParamKey): number | undefined =>
    slidersOf(rows()).find((one) => one.key === key)?.value;
  const { schedule, pending } = useDelayedCommit(send);

  watch(
    rows,
    (now) => {
      for (const one of slidersOf(now)) {
        if (!pending(one.key)) {
          drafts[one.key] = one.value;
        }
      }
    },
    { immediate: true },
  );

  /** Commits the draft of `key` when it differs from the value in force; a refusal puts it back on that value. */
  async function send(key: ParamKey): Promise<void> {
    const value = drafts[key];
    if (value === undefined || value === inForce(key)) {
      return;
    }
    if ((await commit(paramPatch(key, value))) !== null) {
      drafts[key] = inForce(key) ?? value;
    }
  }

  /** A move of a slider: its draft shows at once and the commit waits for the last move. */
  function move(key: ParamKey, value: number): void {
    drafts[key] = value;
    schedule(key);
  }

  return { drafts, move };
}
