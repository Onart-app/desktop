import { computed, ref, watch } from 'vue';

import { useSettings } from '../../entities/settings/index.ts';
import { useSettingActs } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { flagsNote, flagsRefusal, flagsText, flagWords } from './engine-flags-view.ts';

import type { SettingsSetInput } from '@onart/contracts';

/** What one engine's flags row reads from `settings.get` and writes through `settings.set`. */
const ENGINES = {
  comfy: {
    stored: (settings: ReturnType<typeof useSettings>['data']['value']): readonly string[] =>
      settings?.engine?.flags ?? [],
    facts: (settings: ReturnType<typeof useSettings>['data']['value']) => ({
      pending: settings?.engine?.pending ?? false,
      dropped: settings?.engine?.dropped ?? [],
    }),
    patch: (words: readonly string[]): SettingsSetInput => ({ engine: { flags: [...words] } }),
    waiting: (): string => w().web.widgets.cSettingsEnvironment.flags.waitingComfy,
  },
  llama: {
    stored: (settings: ReturnType<typeof useSettings>['data']['value']): readonly string[] =>
      flagWords(settings?.llm.flags ?? ''),
    facts: (settings: ReturnType<typeof useSettings>['data']['value']) => ({
      pending: settings?.llm.flagsFacts?.pending ?? false,
      dropped: settings?.llm.flagsFacts?.dropped ?? [],
    }),
    patch: (words: readonly string[]): SettingsSetInput => ({ llm: { flags: flagsText(words) } }),
    waiting: (): string => w().web.widgets.cSettingsEnvironment.flags.waitingLlama,
  },
} as const;

/**
 * The «Додаткові прапори рушія» row of «Локальний рушій» for one engine (ComfyUI's `engine.flags`, llama.cpp's `llm.flags`): the draft
 * text, the refusal under it and the commit. The stored words come from `settings.get` (the query cache; `settings.changed` refreshes it),
 * never from a copy. A commit (focus left the field, Enter) is ONE `settings.set` of the whole list, recorded in the history; a refusal
 * keeps the typed text and says why under it. The flags act at the engine's next start; the studio stops an idle engine itself, and the
 * note says when it did not.
 */
export function useEngineFlags(engine: keyof typeof ENGINES = 'comfy') {
  const settings = useSettings();
  const acts = useSettingActs();
  const kind = ENGINES[engine];

  const stored = computed(() => kind.stored(settings.data.value));
  const text = ref('');
  const refusal = ref<string | null>(null);
  let sending = false;

  watch(
    stored,
    (now) => {
      text.value = flagsText(now);
      refusal.value = null;
    },
    { immediate: true },
  );

  const note = computed(() =>
    flagsNote({ refusal: refusal.value, ...kind.facts(settings.data.value) }, kind.waiting()),
  );

  /** A commit: focus left the field or Enter. Answers `true` when the studio refused the words (the caret goes back into the field). */
  async function commit(): Promise<boolean> {
    if (sending) {
      return false;
    }
    const words = flagWords(text.value);
    if (flagsText(words) === flagsText(stored.value)) {
      text.value = flagsText(stored.value);
      refusal.value = null;
      return false;
    }
    sending = true;
    try {
      await acts.act(kind.patch(words), w().web.widgets.cSettingsEnvironment.flags.changed);
      refusal.value = null;
    } catch (error) {
      refusal.value = flagsRefusal(error);
      return true;
    } finally {
      sending = false;
    }
    return false;
  }

  /** Esc in the field: takes an unsent edit or a refusal back and keeps the page open; with nothing to take back it lets the page close. */
  function onEscape(event: KeyboardEvent): void {
    if (text.value !== flagsText(stored.value) || refusal.value !== null) {
      text.value = flagsText(stored.value);
      refusal.value = null;
      event.preventDefault();
    }
  }

  return { text, note, commit, onEscape };
}
