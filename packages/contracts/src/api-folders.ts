import { base } from './api-base.ts';
import {
  FolderMoveInputSchema,
  FolderMoveStatusSchema,
  FolderRoomInputSchema,
  FolderRoomSchema,
  GalleryMoveInputSchema,
  GalleryMoveStatusSchema,
  GalleryRoomInputSchema,
  GalleryRoomSchema,
} from './gallery.ts';

/** The `gallery` group: where the gallery's move stands, the move itself and the ask's figures. */
export const galleryProcedures = {
  /** Where the gallery move stands: `idle` (none since the studio started), `moving`, `done`, `failed`. */
  status: base.output(GalleryMoveStatusSchema),
  /**
   * Moves the gallery to another folder as a job: the queue is paused, the files are copied one by one and checked by size and
   * sha256, then every row of the moved projects is rewritten in one transaction and the queue resumes. Answers `moving` once the
   * checks passed; `gallery.move` events carry the progress and the end. The old folder is never touched.
   * `INVALID_INPUT` for a refused folder (`details` of `PathRefusalDetailsSchema`, `key` `to`; `reason`
   * `occupied` for one that holds a different file); `CONFLICT` while a job runs or waits (`reason: busy`), while another move
   * runs (`running`) or when the target's drive is short of space (`low-disk`).
   */
  move: base.input(GalleryMoveInputSchema).output(GalleryMoveStatusSchema),
  /**
   * What a move to `to` would weigh and the free room on `to`'s drive: the ask shows both. A figure that cannot
   * be told is `null`. Changes nothing; `INVALID_INPUT` for a folder that is not a Windows path.
   */
  room: base.input(GalleryRoomInputSchema).output(GalleryRoomSchema),
};

/** The `folders` group: the move of the gallery, models or engine folder as one mechanic. */
export const foldersProcedures = {
  /** Where the move of the models or engine folder stands (the gallery's is `gallery.status`): `idle`, `moving`, `done`, `failed`. */
  status: base.output(FolderMoveStatusSchema),
  /**
   * Moves the gallery, models or engine folder to another folder as one job: what uses the folder is held, the files are
   * copied and checked by size and sha256 (the engine is rebuilt at the target instead of copied, its venv never copied), the
   * folder in force switches live, and then each old file whose copy matched is deleted (the engine's old folder by its own file
   * list). Answers `moving` once the checks passed; `folders.move` events carry the progress and the end. One move runs at a
   * time across the kinds; a stop in the middle resumes by a journal at the next start. `INVALID_INPUT` for a refused folder
   * (`key` `to`), `CONFLICT` while a job, a helper call, a download or an install uses the kind (`reason: busy`), while another
   * move runs (`running`) or when the target's drive is short of space (`low-disk`). Kind `root` is the folder that holds the
   * models and the engines: both go below the new folder in the places they have below the old one, are switched together once
   * both are filled, and a stop before that leaves both in the old folder; `INVALID_INPUT` (`none`) while they stand in no common folder.
   */
  move: base.input(FolderMoveInputSchema).output(FolderMoveStatusSchema),
  /** Stops the running move of the models or engine folder until it switches the folder in force; answers where it stands. */
  cancel: base.output(FolderMoveStatusSchema),
  /**
   * What a move of `kind` to `to` would weigh (the engine's is an estimate) and the free room on `to`'s drive: the ask shows
   * both. A figure that cannot be told is `null`. Changes nothing. For kind `root` it also carries `refusal` when the folder cannot
   * take the models and the engines whatever its room (the folder rules, a folder nothing can be written in, a path too long for the
   * engine's deepest file), so a window judges a pick before it writes it.
   */
  room: base.input(FolderRoomInputSchema).output(FolderRoomSchema),
};
