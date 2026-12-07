import { SPEND_LIMIT_MAX } from '@onart/contracts';
import { computed, ref } from 'vue';

import { moneyText } from '../../entities/cloud/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { isEscape, portFieldListeners } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

/** What a monthly limit field reads: the limit stored (none: absent) and this month's spend. */
export interface SpendView {
  readonly limit: number | undefined;
  readonly spent: number;
}

/** The text a typed limit is read from: a comma counts as the decimal point; empty is no limit (`null`), a text that is no positive sum is refused (`undefined`). */
function limitOfText(typed: string): number | null | undefined {
  const text = typed.trim().replace(',', '.');
  if (text === '') {
    return null;
  }
  const sum = Number(text);
  return Number.isFinite(sum) && sum > 0 && sum <= SPEND_LIMIT_MAX ? sum : undefined;
}

/**
 * A monthly spending limit field: it sends on leaving the field or Enter as ONE write (`write`, which throws when the studio did not take it; an
 * empty text takes the limit away), shows the month's spent line beside it, and refuses a text that is no sum. The text lives only until it
 * is sent; the stored limit shows again after (Esc takes the typed text back). The images' limit and the assistant's are two uses of it.
 */
export function useSpendLimit(
  view: () => SpendView,
  write: (limit: number | null) => Promise<void>,
) {
  const typed = ref<string | undefined>(undefined);
  const refused = ref(false);
  const stored = computed(() => (view().limit === undefined ? '' : moneyText(view().limit ?? 0)));
  const text = computed({
    get: () => typed.value ?? stored.value,
    set: (next: string) => {
      typed.value = next;
      refused.value = false;
    },
  });

  /** Sends the typed text; answers `true` when it was refused (the caret goes back into the field). */
  async function commit(): Promise<boolean> {
    if (typed.value === undefined) {
      return false;
    }
    const limit = limitOfText(typed.value);
    if (limit === undefined) {
      refused.value = true;
      return true;
    }
    try {
      if (limit !== (view().limit ?? null)) {
        await write(limit);
      }
      typed.value = undefined;
      return false;
    } catch {
      // the studio did not take it: the typed text stays for another try, and the toast says so
      showToast({ text: w().web.widgets.cSettingsCloud.limitNotSaved, failed: true });
      return true;
    }
  }

  const listeners = portFieldListeners(commit);
  return {
    text,
    refused,
    /** The value as a fact row says it, for a device that cannot change it. */
    fact: computed(() =>
      view().limit === undefined
        ? w().web.widgets.cSettingsCloud.noLimit
        : `$${moneyText(view().limit ?? 0)}`,
    ),
    /** «Цього місяця ≈ $1.20 з $10»: the month's spent sum and the limit. */
    spentLine: computed(() =>
      w().web.entities.cloud.month(
        moneyText(view().spent),
        view().limit === undefined ? undefined : moneyText(view().limit ?? 0),
      ),
    ),
    onFocusOut: listeners.onFocusOut,
    onKeydown: (event: KeyboardEvent): void => {
      listeners.onKeydown(event);
      if (isEscape(event) && (typed.value !== undefined || refused.value)) {
        typed.value = undefined;
        refused.value = false;
        event.preventDefault();
      }
    },
  };
}

/** What {@link useSpendLimit} gives a limit cell. */
export type SpendLimit = ReturnType<typeof useSpendLimit>;
