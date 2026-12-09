import { z } from 'zod';

import { BytesSchema } from './download.ts';

// Deleting what the studio downloaded: `models.delete | deleteFile | undoDelete`,
// `llm.delete | undoDelete` and `loras.delete | undoDelete`. A delete moves files into a holding folder; an undo within the window brings
// them back; after the window they are really deleted, together with what grew from them.

/** The id of a hold: the files one delete moved aside. It is a path segment on disk, so its shape is fixed. */
export const HoldIdSchema = z.string().regex(/^hold_[0-9a-f]{16}$/);
/** The id of a hold. */
export type HoldId = z.infer<typeof HoldIdSchema>;

/**
 * Why a delete or an undo is refused (`CONFLICT` `details.reason`); the SPA words each from it. `recycle-too-big` and `recycle-off`
 * refuse a file he placed by hand that the drive's Recycle Bin cannot hold (bigger than its capacity; the bin is switched off): such
 * a file is deleted for good only when the same delete comes again with `forGood` (his one confirmation), never otherwise. The
 * refusal's `details` carry `files` (the names) and `bytes` (the size of the first), so the ask can say what it asks about.
 */
export const DELETE_REFUSAL_REASONS = [
  'busy',
  'downloading',
  'nothing-to-delete',
  'in-use',
  'occupied',
  'recycle-too-big',
  'recycle-off',
] as const;
/** Why a delete or an undo is refused. */
export type DeleteRefusalReason = (typeof DELETE_REFUSAL_REASONS)[number];

/** Why a file of the model stayed: another installed model needs it (`shared`), it is not the studio's (`not-ours`), or it lies in a root the studio only reads (`read-only`). */
export const KEPT_REASONS = ['shared', 'not-ours', 'read-only'] as const;

/** A file the delete took away: its name as the lists show it and its size. */
export const DeletedFileSchema = z.object({ name: z.string().min(1), bytes: BytesSchema });
/** A file the delete took away. */
export type DeletedFile = z.infer<typeof DeletedFileSchema>;

/** A file that stayed, with the models that need it (`by`; empty for a file that is not the studio's) and why. */
export const KeptFileSchema = z.object({
  name: z.string().min(1),
  by: z.array(z.string()),
  why: z.enum(KEPT_REASONS),
});
/** A file that stayed. */
export type KeptFile = z.infer<typeof KeptFileSchema>;

/**
 * What a delete did: the `holdId` for `undoDelete`, the files taken away and their total size, those that stayed and why, the
 * profiles that name a deleted LoRA (a profile is a recipe and is left as it is), and, after a forced delete of a shared file,
 * the models that are incomplete now. `choiceStuck` is set when a choice that named a deleted file (the assistant's file, a model's
 * chosen quant) could not be moved off it: the files are held and the undo works, but the settings still name them.
 */
export const DeletedSchema = z.object({
  holdId: HoldIdSchema,
  removed: z.array(DeletedFileSchema),
  kept: z.array(KeptFileSchema),
  profiles: z.array(z.string()),
  freedBytes: BytesSchema,
  broken: z.array(z.string()),
  choiceStuck: z.literal(true).optional(),
});
/** What a delete did. */
export type Deleted = z.infer<typeof DeletedSchema>;

/** Input of every `undoDelete`: the hold a delete answered. */
export const UndoDeleteInputSchema = z.strictObject({ holdId: HoldIdSchema });
/** Input of every `undoDelete`. */
export type UndoDeleteInput = z.infer<typeof UndoDeleteInputSchema>;

/**
 * Output of every `undoDelete`: the files that are back. `choiceStuck` is set when the choice the delete had moved (the assistant's file, a
 * model's chosen quant) could not be put back: the files are back, the settings still name what the delete moved them to.
 */
export const UndoneSchema = z.object({
  restored: z.array(DeletedFileSchema),
  choiceStuck: z.literal(true).optional(),
});
/** Output of every `undoDelete`. */
export type Undone = z.infer<typeof UndoneSchema>;

/** Output of every `openFolder` (`loras`, `llm`, `models`): whether Explorer was asked to open the folder. */
export const OpenedSchema = z.object({ opened: z.boolean() });
/** Output of every `openFolder`. */
export type Opened = z.infer<typeof OpenedSchema>;

/**
 * His answer to the ask that follows `recycle-too-big` | `recycle-off` on a delete: a file he placed by hand that the Recycle Bin
 * cannot hold is then held for the undo window and deleted for good at its end; a file the bin can hold goes to the bin as before.
 * Every delete of a model file takes it, since his act deletes a hand-placed file in every catalog; an agent is `FORBIDDEN` for
 * such a file whatever it sends.
 */
export const DeleteForGoodSchema = z.literal(true).optional();
const forGood = DeleteForGoodSchema;

/** Input of `models.delete`: a «Дифузія» model (or post-processing model) id; all its files go, but those another model needs. */
export const ModelDeleteInputSchema = z.strictObject({ id: z.string().min(1), forGood });
/** Input of `models.delete`. */
export type ModelDeleteInput = z.infer<typeof ModelDeleteInputSchema>;

/**
 * Input of `models.deleteFile`: one file by the model root it lies in and its path under that root (`/` between segments), as
 * `models.files` lists them, and the `model` whose row of «Файли» it is. Without `force` a file any other installed model needs
 * stays; with `force` it goes and the models that needed it are named in `broken`. `forGood` as `DeleteForGoodSchema` says.
 */
export const ModelDeleteFileInputSchema = z.strictObject({
  model: z.string().min(1),
  root: z.string().min(1),
  path: z.string().min(1),
  force: z.boolean().optional(),
  forGood,
});
/** Input of `models.deleteFile`. */
export type ModelDeleteFileInput = z.infer<typeof ModelDeleteFileInputSchema>;

/**
 * Input of `models.revealFile`: one model file of any local catalog, named as that catalog's delete names it: a diffusion file by
 * its model, root and path (`models.deleteFile`); an LLM file by its installed id (`llm.deleteFile`); a LoRA by its catalog name
 * (`loras.delete`); a helper model by its id.
 */
export const ModelRevealFileInputSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('diffusion'),
    model: z.string().min(1),
    root: z.string().min(1),
    path: z.string().min(1),
  }),
  z.strictObject({ kind: z.literal('llm'), id: z.string().min(1) }),
  z.strictObject({ kind: z.literal('lora'), name: z.string().min(1) }),
  z.strictObject({ kind: z.literal('helper'), id: z.string().min(1) }),
]);
/** Input of `models.revealFile`. */
export type ModelRevealFileInput = z.infer<typeof ModelRevealFileInputSchema>;

/** Input of `llm.delete`: the installed id of a model (its file's path under the `llm` folder); its projector goes with it unless another quant pairs it. */
export const LlmDeleteInputSchema = z.strictObject({ id: z.string().min(1), forGood });
/** Input of `llm.delete`. */
export type LlmDeleteInput = z.infer<typeof LlmDeleteInputSchema>;

/** Input of `llm.deleteFile`: the installed id of one file (a projector); `force` removes it although a quant pairs it, and names those quants in `broken`. */
export const LlmDeleteFileInputSchema = z.strictObject({
  id: z.string().min(1),
  force: z.boolean().optional(),
  forGood,
});
/** Input of `llm.deleteFile`. */
export type LlmDeleteFileInput = z.infer<typeof LlmDeleteFileInputSchema>;

/** Input of `loras.delete`: a LoRA by its catalog name (`hf\owner\repo\x.safetensors`). */
export const LoraDeleteInputSchema = z.strictObject({ name: z.string().min(1), forGood });
/** Input of `loras.delete`. */
export type LoraDeleteInput = z.infer<typeof LoraDeleteInputSchema>;

/**
 * Whether a file of the «LLM» or «LoRA» catalog is a download the studio can prove is its own (the rule of a delete): its
 * root is writable, an origin record names it (`originRepo`), and it lies where the studio puts a download of that repo —
 * `hf/<owner>/<repo>/…` (`place`: the path under the type folder, `/` between segments); the seeded hand-placed files match an origin
 * by hash but not by place. The server's plan and the SPA's menus both ask here.
 */
export function downloadedByStudio(file: {
  readOnly: boolean;
  originRepo: string | undefined;
  place: string;
}): boolean {
  return (
    !file.readOnly &&
    file.originRepo !== undefined &&
    file.place.toLowerCase().startsWith(`hf/${file.originRepo.toLowerCase()}/`)
  );
}

/**
 * Input of `settings.openFolder`: a folder of this PC, as the studio shows it in a path row (a gallery, models or engine folder, a
 * project's or a workspace's). A path that is not an existing folder is `NOT_FOUND`; nothing is created.
 */
export const OpenFolderInputSchema = z.strictObject({ path: z.string().trim().min(1).max(1024) });
/** Input of `settings.openFolder`. */
export type OpenFolderInput = z.input<typeof OpenFolderInputSchema>;
