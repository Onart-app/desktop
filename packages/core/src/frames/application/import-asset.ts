import { AppError, pathPairFromWindows } from '@onart/contracts';

import { joinWindows } from '../domain/frame-name.ts';
import { IMAGE_EXTENSION } from '../domain/upload-name.ts';
import { REFS_FOLDER, requireProject } from '../../projects/index.ts';

import type { AssetRepository, FrameFiles, ImageInfo } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Asset, AssetId, AssetImportInput, Project, ProjectId } from '@onart/contracts';

/** What `makeImportAsset` needs. */
export interface ImportAssetDeps {
  assets: AssetRepository;
  files: FrameFiles;
  projects: Pick<ProjectRepository, 'findById'>;
  ids: IdGen;
  clock: Clock;
  /** The anonymous session's sealed files: a ref imported into its project is sealed. Absent: nothing is sealed. */
  session?: SessionPictures | undefined;
}

/** Answers `assets.import`: a file becomes a ref or init image of the project. */
export type ImportAsset = (input: AssetImportInput) => Promise<Asset>;

/** The last segment of a Windows or WSL-style path. */
export const baseName = (path: string): string => path.split(/[\\/]/).at(-1) ?? path;

/** Where an asset's one stored copy lives: `<root>\.onart\refs\<sha256>.<ext>`. */
const storedPath = (project: Project, info: ImageInfo): string =>
  joinWindows(
    project.outputRoot.win,
    REFS_FOLDER,
    `${info.sha256}.${IMAGE_EXTENSION[info.format]}`,
  );

/**
 * Indexes the asset of a stored copy. A parallel import of the same bytes may have won the race: its
 * asset is answered then.
 */
const register = (
  { assets, ids, clock }: Pick<ImportAssetDeps, 'assets' | 'ids' | 'clock'>,
  entry: { id?: AssetId; projectId: ProjectId; name: string; info: ImageInfo; path: string },
): Asset => {
  const { projectId, name, info, path } = entry;
  const asset: Asset = {
    id: entry.id ?? ids.next('asset'),
    projectId,
    sha256: info.sha256,
    name,
    format: info.format,
    width: info.width,
    height: info.height,
    path: pathPairFromWindows(path),
    createdAt: clock.now().toISOString(),
  };
  try {
    assets.insert(asset);
  } catch (error) {
    const winner =
      error instanceof AppError && error.code === 'CONFLICT'
        ? assets.findByHash(projectId, info.sha256)
        : undefined;
    if (winner === undefined) {
      throw error;
    }
    return winner;
  }
  return asset;
};

/**
 * Seals a ref of the anonymous session: the bytes are measured, sealed into `<root>\.onart\refs\<asset id>` (the id, not
 * the hash: a name by the content would let anyone holding a picture confirm it was used) and indexed. The same bytes
 * again answer the asset already there. An asset a parallel import registered first wins, and the container written for
 * the loser is removed.
 */
const sealRef = async (
  deps: ImportAssetDeps,
  session: SessionPictures,
  input: { project: Project; name: string; bytes: Uint8Array },
): Promise<Asset> => {
  const { project, name } = input;
  const bytes = await deps.files.normalizeBytes(input.bytes);
  const info = await deps.files.inspectBytes(bytes);
  const known = deps.assets.findByHash(project.id, info.sha256);
  if (known !== undefined) {
    return known;
  }
  const id = deps.ids.next('asset');
  const path = joinWindows(project.outputRoot.win, REFS_FOLDER, id);
  await session.write(path, '', bytes);
  const asset = register(deps, { id, projectId: project.id, name, info, path });
  if (asset.id !== id) {
    await deps.files.remove(path);
  }
  return asset;
};

/**
 * Stores bytes of a picture the studio keeps (already `normalizeBytes`'d) once per hash as `<root>\.onart\refs\<sha256>.<ext>` and
 * indexes them; the same bytes again answer the asset already there. A copy already on disk is kept.
 */
const storeBytes = async (
  deps: ImportAssetDeps,
  input: { project: Project; name: string; bytes: Uint8Array },
): Promise<Asset> => {
  const { project, name, bytes } = input;
  const info = await deps.files.inspectBytes(bytes);
  const known = deps.assets.findByHash(project.id, info.sha256);
  if (known !== undefined) {
    return known;
  }
  const stored = storedPath(project, info);
  if (!(await deps.files.exists(stored))) {
    await deps.files.writeBytes(stored, bytes).catch((error: unknown) => {
      // A parallel upload of the same bytes wrote the copy first: it is the same file.
      if (!(error instanceof AppError && error.code === 'CONFLICT')) {
        throw error;
      }
    });
  }
  return register(deps, { projectId: project.id, name, info, path: stored });
};

/**
 * Builds the `assets.import` use case: reads the file (hash, format,
 * pixel size), copies it to `<root>\.onart\refs\<sha256>.<ext>` and indexes it. The same bytes
 * imported twice into one project, even in parallel, give the same asset, and the stored copy
 * is written once. Into the anonymous session's project the file is read and sealed instead (`sealRef`).
 * @throws {AppError} `NOT_FOUND` for an unknown project or a missing file, `INVALID_INPUT`
 * for a file that is not a readable PNG, JPEG, WebP, TIFF, AVIF or still GIF.
 */
export const makeImportAsset =
  (deps: ImportAssetDeps): ImportAsset =>
  async ({ projectId, path }) => {
    const project = requireProject(deps.projects, projectId);
    if (deps.session?.isSession(project) === true) {
      const bytes = await deps.session.readPlain(path);
      return sealRef(deps, deps.session, { project, name: baseName(path), bytes });
    }
    const converted = await deps.files.normalizeFile(path);
    if (converted !== undefined) {
      return storeBytes(deps, { project, name: baseName(path), bytes: converted });
    }
    const info = await deps.files.inspect(path);
    const known = deps.assets.findByHash(projectId, info.sha256);
    if (known !== undefined) {
      return known;
    }
    const stored = storedPath(project, info);
    await deps.files.copyIn(path, stored);
    return register(deps, { projectId, name: baseName(path), info, path: stored });
  };

/** Input of `UploadAsset`: a file as bytes and the name it came with. */
export interface UploadAssetInput {
  readonly projectId: ProjectId;
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Answers `assets.upload`: bytes become a ref or init image of the project. */
export type UploadAsset = (input: UploadAssetInput) => Promise<Asset>;

/**
 * Builds the `assets.upload` use case: `assets.import` from bytes — the refs zone, a photo from the
 * phone. The bytes are sniffed and fully decoded, stored once per hash as `<root>\.onart\refs\<sha256>.<ext>` (a copy
 * already on disk is kept) and indexed; the same bytes again, even in parallel, answer the same asset. Into the anonymous
 * session's project the bytes are sealed instead (`sealRef`).
 * @throws {AppError} `NOT_FOUND` for an unknown project, `INVALID_INPUT` with `details` `ImportRefused` for a
 * file that is not a readable, still PNG, JPEG, WebP, TIFF, AVIF or GIF (the last three are stored as PNG).
 */
export const makeUploadAsset =
  (deps: ImportAssetDeps): UploadAsset =>
  async ({ projectId, name, bytes: sent }) => {
    const project = requireProject(deps.projects, projectId);
    if (deps.session?.isSession(project) === true) {
      return sealRef(deps, deps.session, {
        project,
        name: name === '' ? 'upload' : name,
        bytes: sent,
      });
    }
    return storeBytes(deps, {
      project,
      name: name === '' ? 'upload' : name,
      bytes: await deps.files.normalizeBytes(sent),
    });
  };
