import { useSettingActs } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { GRID_WORDS } from './words.ts';

import type { PickKind } from './cell-view.ts';
import type { DegridMode, HelpersSettingsPatch } from '@onart/contracts';

/** What a leaf of the `helpers` settings holds when it was never set: the degrid choice «Авто», a pick the empty word (which forgets the key). */
const emptyWord = (path: readonly string[]): string => (path.at(-1) === 'degrid' ? 'auto' : '');

/** The name of each cell in the history's rows. */
const cellWord = (kind: PickKind): string =>
  ({ upscaler: w().common.upscale, restorer: w().common.restorer, cutout: w().common.cutout })[
    kind
  ];

/**
 * What the cells on top of the catalog do to the settings: one `settings.set` per change, a row of the action history (the view follows `settings.changed`, never the answer).
 * `pick` makes `file` the kind's model, always written (the studio never takes a model for him); `setDegrid` sets the grid choice. A pick loads and downloads
 * nothing. A refusal puts the cell back (the view never moved) with «Не збережено». Call it in `setup`.
 */
export function useHelperPicks() {
  const acts = useSettingActs();

  async function commit(patch: HelpersSettingsPatch, label: string): Promise<boolean> {
    try {
      await acts.act({ helpers: patch }, label, { absent: emptyWord });
      return true;
    } catch {
      showToast({ text: w().web.entities.workspace.look.notSaved, failed: true });
      return false;
    }
  }

  /** Makes `file` (as the folder spells it) the model of `kind`; `name` is its word in the history. */
  const pick = (kind: PickKind, file: string, name: string): Promise<boolean> =>
    commit({ [kind]: file }, `${cellWord(kind)}: ${name}`);

  /** Sets the degrid choice of the upscaler. */
  const setDegrid = (mode: DegridMode): Promise<boolean> =>
    commit({ degrid: mode }, w().web.entities.helpers.grid.changed(GRID_WORDS[mode]));

  return { pick, setDegrid };
}
