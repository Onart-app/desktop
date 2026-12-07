import { base } from './api-base.ts';
import {
  TransferFileInputSchema,
  TransferGalleryContentsSchema,
  TransferGalleryExportInputSchema,
  TransferGalleryImportInputSchema,
  TransferGalleryPreviewSchema,
  TransferSettingsExportInputSchema,
  TransferSettingsImportedSchema,
  TransferSettingsPreviewSchema,
  TransferStatusSchema,
  TransferWrittenSchema,
} from './transfer.ts';

/**
 * The `transfer` group («Перенести на інший ПК» in «Дисковий простір»): the settings with the saved libraries as one file, a gallery
 * with its pictures as another, each written on one PC and read on another. An import only adds: no frame, project, workspace,
 * collection or library item of the studio is changed or removed, and this PC's folders stay its own. All PC-only (they name files
 * of the PC).
 */
export const transferProcedures = {
  /**
   * Writes the settings file: every setting the export's table carries and the saved libraries (prompts, negatives, styles,
   * profiles, trigger words). The keys of the sources, the cloud and the assistant's server go only with `secrets`; the device
   * password never. A file of that name already there stays: the new one takes a number.
   */
  exportSettings: base.input(TransferSettingsExportInputSchema).output(TransferWrittenSchema),
  /** What importing the settings file would change, for the confirm. Changes nothing; `INVALID_INPUT` (`reason: 'format'`) for a file not ours. */
  previewSettings: base.input(TransferFileInputSchema).output(TransferSettingsPreviewSchema),
  /**
   * Replaces the settings with the file's, keeping this PC's folders, network and door (and its keys where the file has none), and
   * adds the library items this studio lacks beside its own. Live, as any setting.
   */
  importSettings: base.input(TransferFileInputSchema).output(TransferSettingsImportedSchema),
  /** The workspaces a gallery export can carry, with their frames and bytes. Changes nothing. */
  galleryContents: base.output(TransferGalleryContentsSchema),
  /**
   * Writes a gallery file as a job: the chosen workspaces with their projects, frames (the trash left out), pictures, sidecars,
   * references, collections, votes, comments and board. Answers `running`; `transfer.status` follows it. `CONFLICT` (`reason:
   * 'running'`) while another export or import runs, (`moving`) while the gallery moves.
   */
  exportGallery: base.input(TransferGalleryExportInputSchema).output(TransferStatusSchema),
  /** What importing a gallery file would add, and the room for it. Changes nothing. */
  previewGallery: base.input(TransferFileInputSchema).output(TransferGalleryPreviewSchema),
  /**
   * Adds a gallery file's workspaces as a job: each becomes a new workspace (a name taken here gets a number), its projects new
   * projects in this PC's gallery, every row a new id; nothing of the studio is changed. Answers `running`; `transfer.status` follows
   * it. A failed or cancelled import adds no row and removes the files it wrote.
   */
  importGallery: base.input(TransferGalleryImportInputSchema).output(TransferStatusSchema),
  /** Where the gallery's export or import stands. */
  status: base.output(TransferStatusSchema),
  /** Stops the running export or import; answers where it stands. */
  cancel: base.output(TransferStatusSchema),
};
