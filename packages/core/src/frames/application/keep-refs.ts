import { assertInRefs } from '../domain/trash-path.ts';
import { findImage, storedPathOf } from './frame-bytes.ts';

import type { UploadAsset } from './import-asset.ts';
import type { AssetRepository, FrameFiles, FrameRepository } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Asset, ImageRef, ProjectId, Turn } from '@onart/contracts';

/** What keeping a turn's refs reads and writes. */
export interface KeepRefsDeps {
  frames: Pick<FrameRepository, 'findById'>;
  assets: Pick<AssetRepository, 'findById' | 'listByProject' | 'findByPath' | 'remove'>;
  /** Removes the file of an import a failed keep takes back (`discardImported`). */
  files: Pick<FrameFiles, 'remove'>;
  projects: Pick<ProjectRepository, 'findById'>;
  /** Opens a ref of the anonymous session from its container. */
  session: Pick<SessionPictures, 'isSession' | 'read'>;
  /** The plain import of a picture into the target project (`assets.upload`, not the session's). */
  uploadAsset: UploadAsset;
  /** Hears a ref that could not be kept. */
  warn?: ((message: string, details: Record<string, unknown>) => void) | undefined;
}

/**
 * One ref of a kept frame's request, as the target project can read it: a ref (a frame or an asset) of the
 * anonymous session is opened in memory and imported into `target` as an asset, plain, as if the user had used the picture
 * there; a ref of a normal project stays as it is. A ref that is gone, or cannot be opened, is dropped (told to `warn`):
 * keeping the frame is not refused for it.
 */
const keptRef = async (
  deps: KeepRefsDeps,
  target: ProjectId,
  ref: ImageRef,
): Promise<ImageRef | undefined> => {
  const found = findImage(deps, ref);
  if (found === undefined) {
    deps.warn?.('a ref of a kept frame is gone', { ref });
    return undefined;
  }
  if (!deps.session.isSession(deps.projects.findById(found.projectId))) {
    return ref;
  }
  const path = storedPathOf(found);
  try {
    const { image } = await deps.session.read(path);
    const asset = await deps.uploadAsset({
      projectId: target,
      // a frame's only name here is its id, the session's: the upload's own default stands in for it in `studio.db`
      name: 'files' in found ? '' : found.name,
      bytes: image,
    });
    return asset.id;
  } catch {
    // the error's message may name a path of the session: only the ref is told, and the keep goes on without it
    deps.warn?.('a ref of a kept frame could not be kept', { ref });
    return undefined;
  }
};

/** A kept frame's twin turn, and the assets that came into the target for it (none that were there before). */
export interface KeptTurn {
  readonly turn: Turn;
  readonly imported: readonly Asset[];
}

/**
 * The turn a frame kept from the anonymous session joins in its target: a generation turn's request has its refs,
 * init and mask imported into the target (`keptRef`), so it names nothing that goes with the session; any other kind of turn
 * (a post-processing run names its session source) becomes an import turn of its own time and author.
 */
export const keptTurn = async (
  deps: KeepRefsDeps,
  target: ProjectId,
  turn: Turn,
): Promise<KeptTurn> => {
  if (turn.kind === 'postprocess') {
    return {
      turn: {
        kind: 'import',
        id: turn.id,
        projectId: turn.projectId,
        threadId: turn.threadId,
        author: turn.author,
        createdAt: turn.createdAt,
      },
      imported: [],
    };
  }
  if (turn.kind !== 'generate') {
    return { turn, imported: [] };
  }
  const before = new Set(deps.assets.listByProject(target).map((asset) => asset.id));
  const { refs, init, mask, ...rest } = turn.request;
  const kept = async (one: ImageRef | undefined) =>
    one === undefined ? undefined : keptRef(deps, target, one);
  const keptRefs: ImageRef[] = [];
  for (const ref of refs ?? []) {
    const next = await kept(ref);
    if (next !== undefined) {
      keptRefs.push(next);
    }
  }
  const keptInit = await kept(init);
  const keptMask = await kept(mask);
  // only what this keep answered: an upload of the user's own landing in the target meanwhile is not the keep's to take back
  const answered = new Set<ImageRef | undefined>([...keptRefs, keptInit, keptMask]);
  return {
    turn: {
      ...turn,
      request: {
        ...rest,
        ...(refs === undefined ? {} : { refs: keptRefs }),
        ...(keptInit === undefined ? {} : { init: keptInit }),
        ...(keptMask === undefined ? {} : { mask: keptMask }),
      },
    },
    imported: deps.assets
      .listByProject(target)
      .filter((asset) => answered.has(asset.id) && !before.has(asset.id)),
  };
};

/**
 * Takes back the assets a keep imported (`KeptTurn.imported`) when the keep fails before its twin turn is announced: the rows go,
 * and a stored file goes with them when no other asset names it. A refs file lies in the target's own refs folder, proven first.
 * Best effort and never throws: the caller's error is what the user hears.
 */
export const discardImported = async (
  deps: Pick<KeepRefsDeps, 'assets' | 'files' | 'projects' | 'warn'>,
  imported: readonly Asset[],
): Promise<void> => {
  for (const asset of imported) {
    try {
      deps.assets.remove(asset.id);
      const root = deps.projects.findById(asset.projectId)?.outputRoot.win;
      if (root !== undefined && deps.assets.findByPath(asset.path.win).length === 0) {
        await deps.files.remove(assertInRefs(root, asset.path.win));
      }
    } catch {
      // nothing is lost by the silence: the ref stays in the target as the user's own import, and the warning names it
      deps.warn?.('a ref of a failed keep could not be taken back', { assetId: asset.id });
    }
  }
};
