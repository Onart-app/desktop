import {
  makeDeletePreset,
  makeDeleteProfile,
  makeListPresets,
  makeListProfiles,
  makeRenamePreset,
  makeRenameProfile,
  makeReorderPresets,
  makeRestoreBuiltinNegatives,
  makeSavePreset,
  makeSaveProfile,
  makeUpdatePreset,
  makeUpdateProfile,
} from '@onart/core';
import { randomIds, systemClock } from '@onart/infra';

import type {
  AdapterRegistry,
  DeletePreset,
  DeleteProfile,
  EventBus,
  ListPresets,
  ListProfiles,
  PresetRepository,
  ProfileRepository,
  ProjectRepository,
  RenamePreset,
  RenameProfile,
  ReorderPresets,
  RestoreBuiltinNegatives,
  SavePreset,
  SaveProfile,
  UpdatePreset,
  UpdateProfile,
} from '@onart/core';

/** The router's library use cases: the user's saved profiles, prompts and negatives. */
export interface LibraryRoutes {
  listProfiles: ListProfiles;
  saveProfile: SaveProfile;
  renameProfile: RenameProfile;
  updateProfile: UpdateProfile;
  deleteProfile: DeleteProfile;
  listPresets: ListPresets;
  savePreset: SavePreset;
  renamePreset: RenamePreset;
  updatePreset: UpdatePreset;
  deletePreset: DeletePreset;
  reorderPresets: ReorderPresets;
  restoreBuiltin: RestoreBuiltinNegatives;
}

/**
 * Wires the library use cases over the stores of the `profiles` and `presets` tables. A profile
 * can only be saved for a model the adapter registry knows, a project's preset for a project the studio knows. Every change publishes
 * `library.changed`.
 */
export const buildLibrary = (context: {
  stores: { profiles: ProfileRepository; presets: PresetRepository; projects: ProjectRepository };
  bus: EventBus;
  adapters: AdapterRegistry;
}): LibraryRoutes => {
  const { stores, bus, adapters } = context;
  const { profiles, presets } = stores;
  const profileDeps = {
    profiles,
    ids: randomIds,
    clock: systemClock,
    bus,
    hasModel: (id: string) => adapters.get(id) !== undefined,
    manifestOf: (id: string) => adapters.get(id)?.manifest,
  };
  const presetDeps = {
    presets,
    projects: stores.projects,
    ids: randomIds,
    clock: systemClock,
    bus,
  };
  return {
    listProfiles: makeListProfiles(profileDeps),
    saveProfile: makeSaveProfile(profileDeps),
    renameProfile: makeRenameProfile(profileDeps),
    updateProfile: makeUpdateProfile(profileDeps),
    deleteProfile: makeDeleteProfile(profileDeps),
    listPresets: makeListPresets(presetDeps),
    savePreset: makeSavePreset(presetDeps),
    renamePreset: makeRenamePreset(presetDeps),
    updatePreset: makeUpdatePreset(presetDeps),
    deletePreset: makeDeletePreset(presetDeps),
    reorderPresets: makeReorderPresets(presetDeps),
    restoreBuiltin: makeRestoreBuiltinNegatives(presetDeps),
  };
};
