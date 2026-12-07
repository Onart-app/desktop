import { memory } from '../entities/memory.ts';
import { workspace } from '../entities/workspace.ts';

/** The Ukrainian words of `web/widgets/c-settings-helper-picks`: the preview decoder's cell. */
export const cSettingsHelperPicks = {
  /** The decoder that fits (the same word as the memory's place «Авто»). */
  auto: memory.place.auto,
  /** The toast of a pick the studio did not store. */
  notSaved: workspace.look.notSaved,
};
