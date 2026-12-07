import { findImage, storedPathOf } from './frame-bytes.ts';
import { baseName } from './import-asset.ts';
import { makeResolveImages, resolvedOf } from './resolve-images.ts';

import type { AssetRepository, FrameBytes, FrameRepository } from './ports.ts';
import type { UploadAsset } from './import-asset.ts';
import type { ResolveImages } from './resolve-images.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Asset, Frame, ImageRef, ProjectId } from '@onart/contracts';

/** What telling a picture that follows stands on. */
export interface FollowRuleDeps {
  frames: Pick<FrameRepository, 'findById'>;
  assets: Pick<AssetRepository, 'findById'>;
  projects: Pick<ProjectRepository, 'findById'>;
  /** Tells a project of the anonymous session. */
  session: Pick<SessionPictures, 'isSession'>;
}

/** What `makeFollowRefs` stands on. */
export interface FollowRefsDeps extends FollowRuleDeps {
  /** The one reader of stored pictures: a session picture is opened from its container. */
  frameBytes: FrameBytes;
  /** The import the user's own `assets.upload` is (its guards, its dedupe by hash, a session's seal). */
  uploadAsset: UploadAsset;
}

/** Brings the image refs of a request into the project they are submitted to. */
export type FollowRefs = (projectId: ProjectId, refs: readonly ImageRef[]) => Promise<ImageRef[]>;

const inSession = (deps: FollowRuleDeps, projectId: ProjectId): boolean =>
  deps.session.isSession(deps.projects.findById(projectId));

/**
 * Whether a stored picture follows into `projectId`: one of another project does, a trashed one too while its row
 * stands. A frame deleted for good does not, and a picture of the anonymous session never goes to a normal project.
 */
const follows = (deps: FollowRuleDeps, projectId: ProjectId, found: Frame | Asset): boolean =>
  found.projectId !== projectId &&
  !('status' in found && found.status === 'purged') &&
  (!inSession(deps, found.projectId) || inSession(deps, projectId));

/** The last segment of a stored path; empty for a session picture, whose container's name says nothing. */
const nameOf = (source: Frame | Asset, fromSession: boolean): string => {
  if (!('files' in source)) {
    return source.name;
  }
  return fromSession ? '' : baseName(storedPathOf(source));
};

/**
 * Builds the step that lets a reference follow the user from project to project: a frame or an asset of another
 * project named by a request becomes an asset of the project it is submitted to, imported as if the user had added the
 * picture there (`assets.upload`: the hash dedupes, so the same picture is one asset however often it is used), and its id
 * replaces the ref. A ref that does not follow (`follows`), or names nothing, stays as it is: `resolveImages` refuses it in
 * its words. A normal frame aimed at the session is sealed there.
 * @throws {AppError} whatever the source's read or the import throws (`NOT_FOUND` for a file that is gone).
 */
export const makeFollowRefs =
  (deps: FollowRefsDeps): FollowRefs =>
  async (projectId, refs) => {
    const followed: ImageRef[] = [];
    for (const ref of refs) {
      const found = findImage(deps, ref);
      if (found === undefined || !follows(deps, projectId, found)) {
        followed.push(ref);
        continue;
      }
      const asset = await deps.uploadAsset({
        projectId,
        name: nameOf(found, inSession(deps, found.projectId)),
        bytes: await deps.frameBytes.read(found),
      });
      followed.push(asset.id);
    }
    return followed;
  };

/**
 * Builds the resolver that answers a picture about to follow from the row it has now, reading no file and writing nothing;
 * any other ref is `makeResolveImages`'s. What `generate.size` reads (a preview imports nothing) and what a submit judges its
 * refusals on before anything is imported (`makeFollowRefs`).
 * @throws {AppError} `NOT_FOUND` as `makeResolveImages`, for a ref that neither is in the project nor follows into it.
 */
export const makeResolveFollowing = (deps: FollowRuleDeps): ResolveImages => {
  const own = makeResolveImages(deps);
  return (projectId, refs) =>
    refs.flatMap((ref) => {
      const found = findImage(deps, ref);
      return found !== undefined && follows(deps, projectId, found)
        ? [resolvedOf(ref, found)]
        : own(projectId, [ref]);
    });
};
