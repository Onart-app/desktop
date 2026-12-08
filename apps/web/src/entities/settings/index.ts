// The settings entity: the settings query and the words of the settings rows that depend on the values: the LAN switch
// and the password of other devices; `useSettingSwitch`, the logic of any switch that is one setting. A refused folder's
// words are `shared/lib`'s (`pathReasonLine`), which every slice that names a folder reads.

export { useFoldersStatus, useSettings } from './queries.ts';
export { lanDescription, useLanAskStore, useLanSwitch } from './lan-switch.ts';
export { PASSWORD_WORDS, usePasswordOn, usePasswordSet } from './password-switch.ts';
export { PROMPT_PLACES, usePromptsPick } from './prompts-pick.ts';
export type { PromptPlace } from './prompts-pick.ts';
export { useSettingSwitch } from './setting-switch.ts';
export { useAddress } from './use-address.ts';
export {
  RIGHT_WORDS,
  RIGHTS_WORDS,
  useModelsDoor,
  useRemoteRights,
  useSettingsReadOnly,
  useRightSwitches,
} from './remote-rights.ts';
export { default as CRootStepsList } from './c-root-steps-list/index.vue';
export { guideSteps, platformOf, rootPlatforms, rootStepsWords } from './root-steps.ts';
export type { RootPlatform } from './root-steps.ts';
export { useKeyWrite, useSecretWrite, useSourceKeysPage, useStoredKeys } from './source-keys.ts';
