import { cardIdOf, SIDECAR_VERSION } from '@onart/contracts';

import { takesMain } from '../domain/card-main.ts';

import type { FrameLock } from './frame-lock.ts';
import type { FrameFiles, FrameRepository } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type {
  CardId,
  Frame,
  FrameSidecar,
  GeneratedSidecar,
  ImportedSidecar,
} from '@onart/contracts';

/** What a sidecar holds besides its version: a generated or an imported frame's content. */
export type SidecarBody =
  Omit<GeneratedSidecar, 'sidecarVersion'> | Omit<ImportedSidecar, 'sidecarVersion'>;

/** A frame of the anonymous session: its picture goes into one sealed container with the sidecar's document. */
interface SealedPicture {
  readonly session: Pick<SessionPictures, 'write'>;
  readonly image: Uint8Array;
}

/**
 * The card a new frame is a version of and the lock its insert runs under: the frame actions' lock, so the main is
 * read, passed on and the row re-read between two actions, never in the middle of one.
 */
export interface VersionOf {
  readonly cardId: CardId;
  readonly lock: FrameLock;
  /**
   * Set when the card is the one a request of several seeds founded: the frame is the card's main while no row of it is active,
   * else a version, whoever its author is (a later seed never takes the main from the first to finish).
   */
  readonly batch?: true | undefined;
}

/** What `storeFrame` may be told besides the document: a sealed picture (the anonymous session), a card to join. */
interface StoreOptions {
  readonly sealed?: SealedPicture | undefined;
  readonly version?: VersionOf | undefined;
}

/**
 * Inserts `frame` as a version of its card under the lock: it becomes the card's main when its author may take it
 * (`takesMain`: the user always, an agent only on a card with no row of the user's), else it waits in the history; a frame of a
 * request's own card (`version.batch`) takes the main only while the card has no active row. The row is
 * read again afterwards, so the frame carries what the insert gave it: the card, `main`, `versionCount` and, as a new main, the
 * marks and the place of the one it replaced.
 */
const insertVersion = (frames: FrameRepository, frame: Frame, version: VersionOf): Promise<Frame> =>
  version.lock(() =>
    Promise.try(() => {
      const joined: Frame = { ...frame, cardId: version.cardId };
      const rows = frames.versionsOf(cardIdOf(joined));
      frames.insert(joined, {
        asMain:
          version.batch === true
            ? rows.every((row) => row.status !== 'active')
            : takesMain(joined.author, rows),
      });
      return frames.findById(joined.id) ?? joined;
    }),
  );

/**
 * Files a new frame whose image is already in place: writes its sidecar JSON, then indexes the frame as
 * `active`. The sidecar goes first, so the index never holds a frame the sidecars could not rebuild.
 *
 * With `options.sealed` (a frame of the anonymous session) there is no image in place and no sidecar file: `sidecarPath` is the
 * container, which holds the picture and the document together, sealed; the frame's row names it as both its image and its
 * sidecar.
 *
 * With `options.version` the frame joins that card instead of founding its own (`insertVersion`); the card is an index field, so the
 * sidecar is the same either way.
 */
export const storeFrame = async (
  { frames, files }: { frames: FrameRepository; files: FrameFiles },
  sidecarPath: string,
  body: SidecarBody,
  { sealed, version }: StoreOptions = {},
): Promise<Frame> => {
  const document: FrameSidecar = { sidecarVersion: SIDECAR_VERSION, ...body };
  const text = `${JSON.stringify(document, null, 2)}\n`;
  if (sealed === undefined) {
    await files.writeText(sidecarPath, text);
  } else {
    await sealed.session.write(sidecarPath, text, sealed.image);
  }
  const frame: Frame = { ...body, status: 'active' };
  if (version !== undefined) {
    return insertVersion(frames, frame, version);
  }
  frames.insert(frame);
  return frame;
};
