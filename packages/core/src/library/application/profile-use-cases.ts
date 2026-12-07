import { AppError, profileRangeIssues } from '@onart/contracts';

import { nameKey } from '../domain/text.ts';

import type { EventBus } from '../../events/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { ProfileRepository } from './ports.ts';
import type {
  Manifest,
  ModelId,
  ProfileId,
  ProfileRenameInput,
  ProfileSaveInput,
  ProfileUpdateInput,
  ProfileValues,
  SavedProfile,
} from '@onart/contracts';

/** What the profile use cases need. */
export interface ProfileDeps {
  profiles: ProfileRepository;
  ids: IdGen;
  clock: Clock;
  /** Gets `library.changed { kind: 'profiles' }` after every change. */
  bus: EventBus;
  /** Whether a model is registered (the adapter registry, in the server). */
  hasModel: (id: ModelId) => boolean;
  /** The manifest of a registered model, whose ranges judge the values a profile stores; none: the values are not judged. */
  manifestOf: (id: ModelId) => Manifest | undefined;
}

/**
 * Refuses `values` the model's ranges do not take (`profileRangeIssues`, the rule of the request check): `INVALID_INPUT` with the typed
 * `details { key: 'profiles', model, field, reason: 'range' }` (`ProfileRangeRefusal`). Only a new write is judged; what is stored stays.
 */
function judge(manifestOf: ProfileDeps['manifestOf'], model: ModelId, values: ProfileValues): void {
  const manifest = manifestOf(model);
  const issue = manifest === undefined ? undefined : profileRangeIssues(manifest, values)[0];
  if (issue !== undefined) {
    throw new AppError('INVALID_INPUT', `${model}: ${issue.message}`, {
      details: { key: 'profiles', model, field: issue.field, reason: 'range' },
    });
  }
}

/** Answers `profiles.list`. */
export type ListProfiles = (input: { model?: ModelId | undefined }) => SavedProfile[];

/** Builds `profiles.list`: every saved profile, oldest first, or the ones of one model. */
export const makeListProfiles =
  ({ profiles }: Pick<ProfileDeps, 'profiles'>): ListProfiles =>
  ({ model }) =>
    profiles.list(model);

const changed = (bus: EventBus): void => {
  bus.publish({ type: 'library.changed', data: { kind: 'profiles' } });
};

/** A profile of the same model that already has `name` (letter case and spacing ignored). */
const taken = (profiles: ProfileRepository, model: ModelId, name: string, except?: ProfileId) =>
  profiles
    .list(model)
    .some((profile) => profile.id !== except && nameKey(profile.name) === nameKey(name));

const nameTaken = (model: ModelId, name: string): AppError =>
  new AppError('CONFLICT', `${model} already has a profile named "${name}"`, {
    details: { model, name },
  });

/** Answers `profiles.save`. */
export type SaveProfile = (input: ProfileSaveInput) => SavedProfile;

/**
 * Builds `profiles.save`: a new profile of the user for one model, with a fresh id; announces
 * `library.changed`.
 * @throws {AppError} `NOT_FOUND` for an unknown model, `INVALID_INPUT` for a value outside the model's range,
 * `CONFLICT` when the model already has a profile of that name.
 */
export const makeSaveProfile =
  ({ profiles, ids, clock, bus, hasModel, manifestOf }: ProfileDeps): SaveProfile =>
  ({ model, name, values }) => {
    if (!hasModel(model)) {
      throw new AppError('NOT_FOUND', `No model ${model}`, { details: { model } });
    }
    judge(manifestOf, model, values);
    if (taken(profiles, model, name)) {
      throw nameTaken(model, name);
    }
    const profile: SavedProfile = {
      id: ids.next('profile'),
      model,
      name,
      values,
      createdAt: clock.now().toISOString(),
    };
    profiles.insert(profile);
    changed(bus);
    return profile;
  };

const find = (profiles: ProfileRepository, id: ProfileId): SavedProfile => {
  const profile = profiles.findById(id);
  if (profile === undefined) {
    throw new AppError('NOT_FOUND', `No profile ${id}`, { details: { id } });
  }
  return profile;
};

/** Answers `profiles.rename`. */
export type RenameProfile = (input: ProfileRenameInput) => SavedProfile;

/**
 * Builds `profiles.rename`. Changing only the letter case of its own name is allowed.
 * @throws {AppError} `NOT_FOUND` for an unknown id, `CONFLICT` when another profile of the
 * model has that name.
 */
export const makeRenameProfile =
  ({ profiles, bus }: Pick<ProfileDeps, 'profiles' | 'bus'>): RenameProfile =>
  ({ id, name }) => {
    const profile = find(profiles, id);
    if (taken(profiles, profile.model, name, id)) {
      throw nameTaken(profile.model, name);
    }
    profiles.rename(id, name);
    changed(bus);
    return { ...profile, name };
  };

/** Answers `profiles.update`. */
export type UpdateProfile = (input: ProfileUpdateInput) => SavedProfile;

/**
 * Builds `profiles.update`: writes new panel values into the user's profile, keeping its id, name,
 * model and date; announces `library.changed`.
 * @throws {AppError} `NOT_FOUND` for an unknown id, `INVALID_INPUT` for a value outside the model's range.
 */
export const makeUpdateProfile =
  ({
    profiles,
    bus,
    manifestOf,
  }: Pick<ProfileDeps, 'profiles' | 'bus' | 'manifestOf'>): UpdateProfile =>
  ({ id, values }) => {
    const profile = find(profiles, id);
    judge(manifestOf, profile.model, values);
    profiles.setValues(id, values);
    changed(bus);
    return { ...profile, values };
  };

/** Answers `profiles.delete`. */
export type DeleteProfile = (input: { id: ProfileId }) => { id: ProfileId };

/**
 * Builds `profiles.delete`: removes the user's profile for good.
 * @throws {AppError} `NOT_FOUND` for an unknown id.
 */
export const makeDeleteProfile =
  ({ profiles, bus }: Pick<ProfileDeps, 'profiles' | 'bus'>): DeleteProfile =>
  ({ id }) => {
    find(profiles, id);
    profiles.remove(id);
    changed(bus);
    return { id };
  };
