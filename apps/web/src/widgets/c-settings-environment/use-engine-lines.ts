import { computed } from 'vue';

import { w } from '../../shared/i18n/index.ts';

import type { ComputedRef, Ref } from 'vue';
import type { EnvironmentView, LlamaView } from '../../entities/environment/index.ts';

/** One engine's row with what it draws beside its layout (`c-engine-line`). */
export interface EngineLine {
  engine: 'comfy' | 'llama';
  name: string;
  view: EnvironmentView;
  version: string | null | undefined;
  words: string | null | undefined;
  wordsHint: string | null;
  /** The flags line stands under the name (the engine is there). */
  flags: boolean;
  press: () => void;
}

/** What the rows are made of: the two views, the switch «Локальна генерація» and the two buttons' presses. */
interface Rows {
  view: Ref<EnvironmentView | null>;
  llama: Ref<LlamaView | null>;
  localOn: Ref<boolean>;
  /** The engine whose download or update waits for the other engine's run, or null. */
  waiting: Ref<'comfy' | 'llama' | null>;
  press: () => void;
  pressLlama: () => void;
}

/**
 * The two engines' rows, ComfyUI then llama.cpp; none before the status is read. ComfyUI's row says in the version's place its state (not installed,
 * local generation off, failed), what an update moves, and nothing while it runs.
 */
export function useEngineLines(rows: Rows): ComputedRef<EngineLine[]> {
  const comfyWords = computed(() => {
    const now = rows.view.value;
    if (now === null) {
      return null;
    }
    switch (now.state) {
      case 'not-installed':
        return rows.localOn.value
          ? w().web.shared.lib.engineWords.notInstalled
          : w().web.entities.environment.localOff;
      case 'failed':
        return now.title;
      case 'installing':
        return null;
      default:
        // what the update moves (the version it brings, the packages behind the lock), said by the row with the white button at its end
        return now.moves;
    }
  });
  const lines = computed<EngineLine[]>(() => {
    const now = rows.view.value;
    if (now === null) {
      return [];
    }
    const comfy: EngineLine = {
      engine: 'comfy',
      name: 'ComfyUI',
      view: now,
      version: now.hero ? null : now.cells[0]?.value,
      words: comfyWords.value,
      wordsHint: null,
      flags: !now.hero,
      press: rows.press,
    };
    const other = rows.llama.value;
    return other === null
      ? [comfy]
      : [
          comfy,
          {
            engine: 'llama',
            name: 'llama.cpp',
            view: other,
            version: other.version,
            // while it runs the progress line under the row says what it does
            words: other.state === 'installing' ? null : other.words,
            wordsHint: other.wordsHint,
            flags: !other.hero && other.version !== null,
            press: rows.pressLlama,
          },
        ];
  });
  // a press that waits for the other engine's run: its row says so at once, and its button is the «Зупинити» that takes it out of the line
  return computed(() =>
    lines.value.map((line) =>
      line.engine === rows.waiting.value
        ? {
            ...line,
            words: w().web.entities.environment.waiting,
            view: { ...line.view, action: null, meta: null, stop: true },
          }
        : line,
    ),
  );
}
