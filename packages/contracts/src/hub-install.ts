import { z } from 'zod';

import { FileBytesSchema } from './download.ts';
import { Sha256Schema } from './ids.ts';
import { LocalFolderSchema, LocalReadSchema } from './local-model.ts';
import { ModelIdSchema } from './manifest.ts';
import { HfRepoIdSchema } from './manifest-loras.ts';
import { ModelFileRefSchema } from './model-files.ts';

// A checkpoint of a Hugging Face repo the studio installed: what it keeps of it in `data/catalog/installs/<model id>.json` and the
// shapes of the call that installs one.

/** A commit of a Hugging Face repo: 40 hex characters, the revision a file is pinned at. */
export const HubRevisionSchema = z.string().regex(/^[0-9a-f]{40}$/);

/**
 * One installed repo, one file: the commit the file was judged at and pinned to, its path in the repo, its size and the LFS sha256 the
 * downloader verifies, the folder its loader reads it from, what its header said (the model is judged from it again at each read, so a
 * family's update reaches it) and when the press was accepted. The model's id is `hubModelId(repo)`; whether the file is here comes
 * from the file, never from this record.
 */
export const HubInstallSchema = z.object({
  repo: HfRepoIdSchema,
  revision: HubRevisionSchema,
  path: z.string().min(1),
  bytes: FileBytesSchema,
  sha256: Sha256Schema,
  folder: LocalFolderSchema,
  read: LocalReadSchema,
  /** Epoch ms of the press. */
  at: z.number().nonnegative(),
});
/** One installed repo, one file. */
export type HubInstall = z.infer<typeof HubInstallSchema>;

/**
 * Input of `models.install`: the repo and the commit the page was read at (the install is refused as `stale` when the repo moved on),
 * and the file of the repo to install when the page names one (absent: the file the page stands for).
 */
export const ModelInstallInputSchema = z.strictObject({
  repo: HfRepoIdSchema,
  revision: HubRevisionSchema,
  file: z.string().min(1).optional(),
});
/** Input of `models.install`. */
export type ModelInstallInput = z.infer<typeof ModelInstallInputSchema>;

/** Output of `models.install`: the model the repo makes and the files queued for it (its file and the family's missing parts). */
export const ModelInstallResultSchema = z.object({
  id: ModelIdSchema,
  queued: z.array(ModelFileRefSchema.extend({ name: z.string().min(1) })),
});
/** Output of `models.install`. */
export type ModelInstallResult = z.infer<typeof ModelInstallResultSchema>;
