import { watch } from 'vue';
import { useRoute } from 'vue-router';

import { sectionTarget, useLocalTypeStore } from '../entities/local-models/index.ts';
import { notify } from '../shared/lib/index.ts';
import { showToast } from '../shared/ui/index.ts';

/** What else a background end needs besides its words. */
export interface OffScreenOptions {
  /** A condition the section's end must meet besides (no file of the catalog still waiting); always true by default. */
  when?: () => boolean;
  /**
   * Whether the end also writes a `notice` row in «Сповіщення», whether or not the section is open (default); false for an end whose
   * own list keeps it (a broken download stays in the downloads window's «Не вдалося»).
   */
  row?: boolean;
}

/**
 * The end of work that no list of its own keeps (a model, LLM or LoRA run ended): whenever `seq` changes and `when` holds, the end is a
 * `notice` row in «Сповіщення» (unless `row` is false), and `text` is toasted unless the settings section `section` is open (on screen
 * the section's own row is the feedback — one feedback per event); a catalog id (`models`, `loras`, `llm`) is open while «Локальні моделі» shows that type. The app root calls the watches built on it once.
 */
export function useOffScreenToast(
  seq: () => number,
  section: string,
  text: string | (() => string),
  { when = () => true, row = true }: OffScreenOptions = {},
): void {
  const route = useRoute();
  const types = useLocalTypeStore();
  const wanted = sectionTarget(section);
  /** Whether the section (and, for a catalog, its type) is what the window shows now. */
  const onScreen = (): boolean => {
    const open = route.query.settings;
    return (
      typeof open === 'string' &&
      sectionTarget(open).section === wanted.section &&
      (wanted.type === undefined || wanted.type === types.type)
    );
  };
  watch(seq, () => {
    if (!when()) {
      return;
    }
    // the words are read at the end, in the language the window speaks then
    const shown = typeof text === 'string' ? text : text();
    if (row) {
      notify({ text: shown, tone: 'notice' });
    }
    if (!onScreen()) {
      showToast({ text: shown });
    }
  });
}
