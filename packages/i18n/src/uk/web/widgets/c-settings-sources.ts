import { cSettingsCloud } from './c-settings-cloud.ts';
import { workspace } from '../entities/workspace.ts';

/** The Ukrainian words of `web/widgets/c-settings-sources`: the secret cell of a source's key. */
export const cSettingsSources = {
  /** The cell's placeholder, by whether a key is stored. */
  keySet: cSettingsCloud.keySet,
  keyNone: workspace.look.noIcons,
  /** The ✕ that forgets a stored key. */
  forget: 'Забути',
  /** The eye that shows or hides what is typed. */
  hideKey: 'Сховати ключ',
  showKey: 'Показати ключ',
  /** The toast of a key the studio did not store. */
  notSaved: workspace.look.notSaved,
};
