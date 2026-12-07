// The library module: the user's saved profiles, saved prompts and negatives.
export {
  makeDeletePreset,
  makeMoveProjectTexts,
  makeListPresets,
  makeRenamePreset,
  makeReorderPresets,
  makeRestoreBuiltinNegatives,
  makeSavePreset,
  makeUpdatePreset,
  projectHoldsTexts,
  projectTextCount,
} from './application/preset-use-cases.ts';
export type {
  DeletePreset,
  ListPresets,
  RenamePreset,
  ReorderPresets,
  RestoreBuiltinNegatives,
  SavePreset,
  UpdatePreset,
} from './application/preset-use-cases.ts';
export {
  makeDeleteProfile,
  makeListProfiles,
  makeRenameProfile,
  makeSaveProfile,
  makeUpdateProfile,
} from './application/profile-use-cases.ts';
export type {
  DeleteProfile,
  ListProfiles,
  RenameProfile,
  SaveProfile,
  UpdateProfile,
} from './application/profile-use-cases.ts';
export type { PresetRepository, ProfileRepository } from './application/ports.ts';
export { textKey } from './domain/text.ts';
