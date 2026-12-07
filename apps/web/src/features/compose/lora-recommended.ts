import { addTriggerWords, recommendedApplied, recommendedProfile } from '@onart/contracts';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { draftFlips, quiet } from './draft-burst.ts';
import { useDraftStore } from './draft-store.ts';
import { errorToast } from './error-text.ts';
import { snapshotParams } from './frame-params.ts';
import { resetSize } from './size.ts';

import type { LoraRecommendation, ModelInfo, RecommendedProfile } from '@onart/contracts';
import type { Composer } from './composer.ts';
import type { DraftWrite } from './draft-store.ts';
import type { DraftParams } from './frame-params.ts';

/** The words of the profile menu's last row. */
const words = () => w().web.features.compose.loraRecommended;

/** The draft fields the act may write: what «Скасувати» puts back, so the draft is whole again. */
const WRITTEN = [
  'loras',
  'prompt',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'size',
  'sizeLocked',
  'sizeRatio',
  'sizeBase',
  'sizeLong',
] as const satisfies readonly (keyof DraftParams)[];

/** What the recommendation sets of the draft's request-wide settings. */
interface Settings {
  /** The steps, cfg, sampler and scheduler the LoRAs agree on, set the way the profile sets them. */
  write: DraftWrite;
  /** «Розмір» the LoRAs agree on (null: the profile's own); undefined: none, or the panel has no size row. */
  sizeBase: number | null | undefined;
}

/** What `recommended` sets, only what the LoRAs state, through the profile's own path (`recommendedApplied`): cfg follows the negative prompt. */
function settingsOf(
  recommended: RecommendedProfile,
  composer: Composer,
  info: ModelInfo,
  negativeOn: boolean,
): Settings {
  const base = composer.choice.value?.base;
  if (base === undefined) {
    return { write: {}, sizeBase: undefined };
  }
  const applied = recommendedApplied(recommended, base, info, negativeOn);
  return {
    write: {
      ...(recommended.steps === undefined ? {} : { steps: applied.steps }),
      ...(recommended.cfg === undefined ? {} : { cfg: applied.cfg }),
      ...(applied.sampler === undefined ? {} : { sampler: applied.sampler }),
      ...(applied.scheduler === undefined ? {} : { scheduler: applied.scheduler }),
    },
    sizeBase:
      recommended.longSide === undefined || info.limits === undefined
        ? undefined
        : (applied.sizeBase ?? null),
  };
}

/** The names of what an act set, as its toast lists them: the strengths, each setting, the words added. */
function setNames(
  recommended: RecommendedProfile,
  set: Settings,
  added: readonly string[],
): string {
  const { fields } = words();
  const { write } = set;
  return [
    ...(recommended.loras.length > 0 ? [fields.strength] : []),
    ...(write.steps === undefined ? [] : [fields.steps]),
    ...(write.cfg === undefined ? [] : [fields.cfg]),
    ...(write.sampler === undefined ? [] : [fields.sampler]),
    ...(write.scheduler === undefined ? [] : [fields.scheduler]),
    ...(set.sizeBase === undefined ? [] : [fields.longSide]),
    ...(added.length === 0 ? [] : [fields.words]),
  ].join(', ');
}

/**
 * The profile menu's last row «Рекомендовані налаштування LoRA»: the press asks the studio what each LoRA in the draft recommends on the
 * panel's model (`loras.recommended`) and sets what they state: each LoRA's own strength, the steps, cfg (the way the profile sets it, so
 * it follows the negative prompt), sampler, scheduler and «Розмір» every one of them agrees on, and the trigger words the prompt does not
 * hold yet, at its end. The prompt stays his: words are only added. One toast says what was set and its «Скасувати» takes the whole act
 * back; a LoRA that states nothing says so and changes nothing. `composer` is the panel's. Call it in `setup`.
 */
export function useRecommendedLoras(composer: Composer) {
  const { client } = useStudioApi();
  const draft = useDraftStore();

  return async function applyRecommended(): Promise<void> {
    const model = composer.info.value;
    const chosen = draft.loras.map((lora) => lora.name);
    if (model === undefined || chosen.length === 0) {
      return;
    }
    let recs: LoraRecommendation[];
    try {
      recs = await Promise.all(
        chosen.map((name) => client.loras.recommended({ model: model.id, name })),
      );
    } catch (error) {
      showToast(errorToast(error, words().notRead));
      return;
    }
    const recommended = recommendedProfile(recs, model);
    const conflicts = recommended.conflicts.map((setting) => words().fields[setting]).join(', ');
    const disagree = conflicts === '' ? '' : words().disagree(conflicts);
    if (recommended.empty) {
      showToast({ text: disagree === '' ? words().none : disagree });
      return;
    }
    const set = settingsOf(recommended, composer, model, draft.negativeOn);
    const prompt = addTriggerWords(draft.prompt, recommended.triggerWords);
    const before = snapshotParams(draft, WRITTEN);
    quiet(() => {
      draft.assign({
        ...set.write,
        loras: draft.loras.map((lora) => ({
          ...lora,
          strength:
            recommended.loras.find((one) => one.name === lora.name)?.strength ?? lora.strength,
        })),
        ...(prompt.added.length === 0 ? {} : { prompt: prompt.text }),
      });
      if (set.sizeBase !== undefined) {
        draft.applySize(resetSize(draft.aspect, set.sizeBase));
      }
    });
    showToast({
      text: [words().applied(setNames(recommended, set, prompt.added)), disagree]
        .filter((part) => part !== '')
        .join('. '),
      mark: 'params' as const,
      ...draftFlips(draft, WRITTEN, before),
    });
  };
}
