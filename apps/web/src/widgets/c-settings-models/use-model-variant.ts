import { w } from '../../shared/i18n/index.ts';
import { NEXT_TASK, roleKey } from '../../entities/model-files/index.ts';
import { useSettingActs } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useOptimisticSetting } from './use-optimistic-setting.ts';

const t = () => w().web.widgets.cSettingsModels;

/** `settings.models.variants`: a model id → a role → the variant id the user picked (only departures from the default). */
type Picks = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** What a role with no stored pick holds in the optimistic setting: the studio's own choice («Автоматично»); no variant id is empty. */
const AUTO = '';

/**
 * The variant pick of a model's role («Автоматично»): one `settings.set({ models: { variants: { [model]: { [role]: id } } } })`
 * per pick, over `useOptimisticSetting` (the same pending → saved, latest press wins, refusal reverts; the key is
 * `roleKey(model, role)`). `picks` is `settings.models.variants`
 * (only departures are stored: a role with no entry is automatic); `stamp` is the settings query's `dataUpdatedAt`. `variantOf` answers the pick in force, or `undefined`
 * while the role is automatic.
 */
export function useModelVariant(picks: () => Picks | undefined, stamp: () => number) {
  const acts = useSettingActs();
  const heldOf = (picked: Picks | undefined, target: string, role: string): string =>
    picked?.[target]?.[role] ?? AUTO;
  const setting = useOptimisticSetting<string>({
    // the key is `target/role`; neither part holds a «/»
    held: (key) =>
      heldOf(picks(), key.slice(0, key.lastIndexOf('/')), key.slice(key.lastIndexOf('/') + 1)),
    stamp,
    source: picks,
  });

  /** The pick to show for a role: the pressed one while it is on its way, the answered one until the settings catch up, else the setting; undefined while automatic. */
  const variantOf = (target: string, role: string): string | undefined => {
    const id = setting.valueOf(roleKey(target, role));
    return id === AUTO ? undefined : id;
  };

  /**
   * Picks the variant of a role. A refusal is a toast; an accepted pick is a toast too, «Діє з наступної задачі», unless
   * `here` says the file is not on disk (the next task would be refused, and the row's download says what to do).
   */
  async function setVariant(
    target: string,
    role: string,
    id: string,
    here: boolean,
  ): Promise<void> {
    const outcome = await setting.set(roleKey(target, role), id, async () => {
      const answer = await acts.act(
        { models: { variants: { [target]: { [role]: id } } } },
        t().variantChanged,
      );
      return heldOf(answer.models.variants, target, role);
    });
    if (outcome === 'refused') {
      showToast({ text: t().notSaved, failed: true });
    } else if (outcome === 'applied' && here) {
      showToast({ text: NEXT_TASK });
    }
  }

  return { variantOf, setVariant };
}
