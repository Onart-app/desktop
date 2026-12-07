// The library tests' world: the fakes wired the way the server wires them, two projects, and the helpers that read a refusal.
import { AppError, MAIN_WORKSPACE_ID } from '@onart/contracts';

import {
  makeDeletePreset,
  makeDeleteProfile,
  makeListPresets,
  makeListProfiles,
  makeMoveProjectTexts,
  makeRenamePreset,
  makeRenameProfile,
  makeReorderPresets,
  makeRestoreBuiltinNegatives,
  makeSavePreset,
  makeSaveProfile,
  makeUpdatePreset,
  makeUpdateProfile,
} from '../library/index.ts';
import {
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryPresets,
  makeMemoryProjects,
  makeMemoryProfiles,
  makeSequentialIds,
} from './index.ts';

import type { Manifest, Preset, ProfileValues, Project } from '@onart/contracts';

const BUILTINS: Preset[] = [
  {
    id: 'pre_nb00000001',
    kind: 'negative',
    name: 'General',
    text: 'blurry, low quality',
    builtin: true,
  },
  { id: 'pre_nb00000002', kind: 'negative', name: 'People', text: 'bad anatomy', builtin: true },
  {
    id: 'pre_nb00000003',
    kind: 'negative',
    name: 'Landscape',
    text: 'tilted horizon',
    builtin: true,
  },
];

/** A project `setup` holds. */
export const PROJECT = 'prj_aaaaaaaaaa' as const;
/** Another project `setup` holds. */
export const OTHER_PROJECT = 'prj_bbbbbbbbbb' as const;

/** Panel values for a saved profile. */
export const VALUES: ProfileValues = { steps: 25, cfg: 1, cfgWithNegative: 2.5 };

/** A studio's library over the fakes; `hasModel` says which models profiles may be saved for (none by default); `manifestOf` gives the ranges their values are judged by (none by default: not judged). */
export const setup = (
  hasModel: (id: string) => boolean = () => false,
  manifestOf: (id: string) => Manifest | undefined = () => undefined,
) => {
  const clock = makeFixedClock('2026-10-17T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const ids = makeSequentialIds();
  const profiles = makeMemoryProfiles();
  const presets = makeMemoryPresets(BUILTINS);
  const profileDeps = { profiles, ids, clock, bus, hasModel, manifestOf };
  const projects = makeMemoryProjects();
  for (const id of [PROJECT, OTHER_PROJECT]) {
    projects.insert({
      id,
      slug: id.slice(4),
      name: id,
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: { win: 'E:\\p', wsl: '/mnt/e/p' },
      createdAt: '2026-10-17T12:00:00.000Z',
    } satisfies Project);
  }
  const presetDeps = { presets, projects, ids, clock, bus };
  return {
    bus,
    presets,
    saveProfile: makeSaveProfile(profileDeps),
    listProfiles: makeListProfiles(profileDeps),
    renameProfile: makeRenameProfile(profileDeps),
    updateProfile: makeUpdateProfile(profileDeps),
    deleteProfile: makeDeleteProfile(profileDeps),
    savePreset: makeSavePreset(presetDeps),
    listPresets: makeListPresets(presetDeps),
    renamePreset: makeRenamePreset(presetDeps),
    updatePreset: makeUpdatePreset(presetDeps),
    deletePreset: makeDeletePreset(presetDeps),
    reorderPresets: makeReorderPresets(presetDeps),
    restoreBuiltin: makeRestoreBuiltinNegatives(presetDeps),
    moveProjectTexts: makeMoveProjectTexts(presetDeps),
  };
};

/** The code of the `AppError` `run` throws, `undefined` when it throws nothing. */
export const codeOf = (run: () => unknown): string | undefined => {
  try {
    run();
  } catch (error) {
    return error instanceof AppError ? error.code : 'not an AppError';
  }
  return undefined;
};
