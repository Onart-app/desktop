import { DEFAULT_THREAD_SLUG } from '@onart/contracts';

import { childName, frameBaseName, postProcessKindOf } from '../domain/frame-name.ts';
import { isSealedFrame } from '../domain/session-frame.ts';
import { uploadBaseName } from '../domain/upload-name.ts';
import { baseNameOf } from './move-pair.ts';

import type { FrameRepository } from './ports.ts';
import type { Frame, ModelId } from '@onart/contracts';

/** What naming a frame of the anonymous session as a kept one needs. */
export interface KeptNames {
  readonly frames: Pick<FrameRepository, 'findById'>;
  /** The model's short name for a file name (`qwen21`); the composition root reads it from the model's manifest. */
  readonly short: (model: ModelId) => string;
}

/** The name the frame would have had if it were just made, before its own procedure's suffix. */
const madeName = ({ short }: KeptNames, frame: Frame): string => {
  if (frame.origin === 'generated') {
    return frameBaseName(
      frame.topic ?? DEFAULT_THREAD_SLUG,
      short(frame.model),
      frame.profile,
      frame.seed,
    );
  }
  return frame.upload === undefined
    ? baseNameOf(frame.files.image.win)
    : uploadBaseName(frame.upload.name);
};

/**
 * The base file name a frame of the anonymous session takes outside it, as if it had just been made in a
 * project's `main` thread: `<topic>_<model>_<profile>_s<seed>` for a generated frame, the sent name for an import, a post-processed
 * child its parent's name plus the procedure's suffix. A parent still in the session is named the same way, one that was kept
 * already by its file. The session names its files by id, so this is the one place the frame's real name is made; a clash
 * is the caller's (`_v2`).
 */
export const keptBaseName = (names: KeptNames, frame: Frame): string => {
  const kind = frame.parentId === null ? undefined : postProcessKindOf(frame.mode);
  if (kind === undefined) {
    return madeName(names, frame);
  }
  const parent = frame.parentId === null ? undefined : names.frames.findById(frame.parentId);
  // an `upscale` child names the long side it ends at (the session knows no more of the request)
  const suffix = kind === 'upscale' ? String(Math.max(frame.width, frame.height)) : undefined;
  if (parent === undefined) {
    return childName(madeName(names, frame), kind, suffix);
  }
  return childName(
    isSealedFrame(parent) ? keptBaseName(names, parent) : baseNameOf(parent.files.image.win),
    kind,
    suffix,
  );
};
