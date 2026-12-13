import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';
import { cSettingsLlm } from './c-settings-llm.ts';

/** The Ukrainian words of `web/widgets/c-settings-loras`. */
export const cSettingsLoras = {
  /** The strip of an empty catalog and the empty state of the section. */
  noLoras: common.noLora,
  files: cSettingsLlm.files,
  /** The trigger words: the section's head, the field's placeholder and the value of none. */
  triggers: 'Тригери',
  triggersNone: workspace.look.noIcons,
  triggersNotSaved: 'Тригери не збережено: спробуй ще раз',
};
