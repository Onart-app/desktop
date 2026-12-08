import { z } from 'zod';

import {
  ActiveDownloadsSchema,
  DownloadFileRefSchema,
  EndedDownloadsSchema,
  FailedDismissedSchema,
  LeftoverDeletedSchema,
} from './active-downloads.ts';
import { base } from './api-base.ts';
import { FacetSchema } from './catalog-filter.ts';
import {
  DiffusionCatalogInputSchema,
  DiffusionCatalogSchema,
  DiffusionDetailInputSchema,
  DiffusionDetailSchema,
  DiffusionFacetsInputSchema,
} from './diffusion.ts';
import {
  LlmDownloadCancelInputSchema,
  LlmDownloadCancelResultSchema,
  LlmDownloadInputSchema,
  LlmDownloadResultSchema,
  LlmHubDetailInputSchema,
  LlmHubDetailSchema,
  LlmHubFacetsInputSchema,
  LlmHubListInputSchema,
  LlmHubListSchema,
  LlmInstalledListSchema,
  LlmOpenFolderInputSchema,
  LlmServerStatusSchema,
} from './llm-hub.ts';
import {
  HelperCancelInputSchema,
  HelperCancelResultSchema,
  HelperDetailSchema,
  HelperDownloadResultSchema,
  HelperFacetsInputSchema,
  HelperListInputSchema,
  HelperListSchema,
  HelperDeleteInputSchema,
  HelperOpenFolderInputSchema,
  HelperRowInputSchema,
} from './helper-hub.ts';
import { ModelInstallInputSchema, ModelInstallResultSchema } from './hub-install.ts';
import { LoraRecommendationSchema, LoraRecommendedInputSchema } from './lora-recommended.ts';
import { LoraEntrySchema, LoraTriggerWordsInputSchema, LoraTriggerWordsSchema } from './lora.ts';
import {
  HubDetailInputSchema,
  HubDetailSchema,
  HubFacetsInputSchema,
  HubListInputSchema,
  HubListSchema,
  LoraCancelInputSchema,
  LoraCancelResultSchema,
  LoraDownloadInputSchema,
  LoraDownloadResultSchema,
} from './lora-hub.ts';
import { ModelIdSchema } from './manifest.ts';
import {
  DeletedSchema,
  LlmDeleteFileInputSchema,
  LlmDeleteInputSchema,
  LoraDeleteInputSchema,
  ModelDeleteFileInputSchema,
  ModelDeleteInputSchema,
  ModelRevealFileInputSchema,
  OpenedSchema,
  UndoDeleteInputSchema,
  UndoneSchema,
} from './model-delete.ts';
import {
  ModelCancelInputSchema,
  ModelCancelResultSchema,
  ModelDownloadInputSchema,
  ModelDownloadResultSchema,
  ModelFilesInputSchema,
  ModelOpenFolderInputSchema,
  ModelTargetFilesSchema,
} from './model-files.ts';
import { ModelInfoSchema, ModelListInputSchema } from './model-info.ts';
import { PathPairSchema } from './paths.ts';
import { LlmCancelInputSchema, LlmCancelResultSchema, LlmModelsSchema } from './prompt.ts';

// The three groups that hold downloaded models: each lists every one of its procedures here, so what a catalog can
// do — list, download, delete and undo — reads in one place. `api.ts` spreads them into `apiContract`.

/** `loras.*`: the catalog, the Hugging Face hub, downloads, and deleting a LoRA the studio downloaded. */
export const lorasProcedures = {
  /** The catalog, judged against `model` when given (compatible first). */
  list: base
    .input(z.strictObject({ model: ModelIdSchema.optional() }))
    .output(z.array(LoraEntrySchema)),
  /**
   * What an installed LoRA's own file and card recommend for drawing with it: strength, steps, cfg, sampler, scheduler and
   * size, each with its source and line, and the trigger words; a value only when its source states it for drawing, and a sampler or
   * scheduler only when `model` lists it. Reads the file's header and the kept card, never the network. `NOT_FOUND` for a LoRA or
   * model the studio does not know.
   */
  recommended: base.input(LoraRecommendedInputSchema).output(LoraRecommendationSchema),
  /** Opens the configured drop folder in Explorer and returns it. */
  openFolder: base.output(z.object({ path: PathPairSchema })),
  /** Stores the user's trigger words for a file; an empty list forgets them. */
  setTriggerWords: base.input(LoraTriggerWordsInputSchema).output(LoraTriggerWordsSchema),
  /**
   * The Hugging Face LoRAs for the model's hub bases: ONE page of the cached list, merged and
   * deduped, gated repos dropped, sorted, filtered by `filters`, kept to the installed ones by `installed` (a LoRA file the hub does not know is a row of its own) and narrowed on the studio, with the freshness of the
   * data (`fetch`), `total` and `next`.
   */
  hubList: base.input(HubListInputSchema).output(HubListSchema),
  /**
   * The counts of the filter popover for that list: per field the values with how many repos have each, under the
   * filters and the narrowing text in force (every other field applied). `field` + `all: true` asks one field's whole list.
   */
  hubFacets: base.input(HubFacetsInputSchema).output(z.array(FacetSchema)),
  /**
   * One repo of that list in full: the pinned revision, a plain-text README excerpt, pictures,
   * trigger words and every file with its fit verdict and local state. `NOT_FOUND` for a repo not in the
   * model's list; `CONFLICT` with `details.reason` `offline` | `rate-limited` (+ `retryAt`) when nothing is cached.
   */
  hubDetail: base.input(HubDetailInputSchema).output(HubDetailSchema),
  /**
   * Queues one file of a repo for download into `<first writable model root>\loras\hf\<owner>\<repo>\<path>`
   * on the same one-file-at-a-time chain as model files and answers at once; progress and the end arrive as
   * `loras.download` events. A file already present answers its `present` state and queues nothing.
   * `NOT_FOUND`; `UNSUPPORTED_BY_MODEL` when the header says it does not fit; `CONFLICT` with `details.reason`
   * `no-model-root` | `low-disk` | `stopping` | `gated` | `path` | `offline` | `rate-limited`. PC-only.
   */
  download: base.input(LoraDownloadInputSchema).output(LoraDownloadResultSchema),
  /** Stops one queued or running LoRA download (a `.part` stays); idempotent. PC-only. */
  cancelDownload: base.input(LoraCancelInputSchema).output(LoraCancelResultSchema),
  /**
   * Deletes a LoRA the studio downloaded: the file moves to the studio's holding folder, `undoDelete` brings it
   * back for 60 s, then it goes for good with its rows and caches. A LoRA the studio did not download stays
   * (`CONFLICT` `nothing-to-delete`); a queued or running job that names it refuses (`busy`), and so does a queued or running
   * download of it (`downloading`). The profiles that name it are listed and left as they are. PC-only.
   */
  delete: base.input(LoraDeleteInputSchema).output(DeletedSchema),
  /** Brings a delete back byte for byte while its hold lasts; `NOT_FOUND` after the window, `CONFLICT` `occupied` when the path was taken. PC-only. */
  undoDelete: base.input(UndoDeleteInputSchema).output(UndoneSchema),
};

/** `models.*`: the «Дифузія» catalog, model files, downloads, and deleting a model the studio downloaded. */
export const modelsProcedures = {
  /** Every registered model as the UI draws it: modes, profiles, ranges, options; with `missing`, also the catalog models whose files are not all here. */
  list: base.input(ModelListInputSchema).output(z.array(ModelInfoSchema)),
  /**
   * Every manifest model's and post-processing model's downloadable files with their state over
   * the model roots (missing, damaged, present; Comfy Desktop's roots are read-only), plus the
   * progress of a file being downloaded. The first call after a new file
   * appears hashes it, which takes a while for a multi-GB model. With no input it answers the
   * «Встановлені» view (the catalog models only once a file of theirs is present or queued); `{ models }` answers
   * those models whatever their state (a catalog card). Each variant carries its memory `fit`.
   */
  files: base.input(ModelFilesInputSchema.optional()).output(z.array(ModelTargetFilesSchema)),
  /**
   * The «Дифузія» catalog: ONE page of the models the studio can download and run, ordered by `sort`,
   * cut by `filters` (memory, maker, licence, size), narrowed by `narrow`, each row marked by how its chosen files fit this
   * PC. The catalog is local data: no Hugging Face call. Any host.
   */
  catalog: base.input(DiffusionCatalogInputSchema).output(DiffusionCatalogSchema),
  /**
   * The counts the filter popover shows: per field of the catalog, the values with how many rows have each under
   * the query (every other field applied), in the order of the fields. With `field` only that field; with `all: true` its whole
   * list. Without a GPU reading the `memory` facet is left out. Any host.
   */
  catalogFacets: base.input(DiffusionFacetsInputSchema).output(z.array(FacetSchema)),
  /**
   * A catalog model's card: the row, its description, the README and pictures of its Hugging Face card (cached by commit;
   * offline answers the row with its committed thumbnail alone) and its parameters at three levels. `NOT_FOUND` for a model
   * that is not in the catalog. Any host.
   */
  detail: base.input(DiffusionDetailInputSchema).output(DiffusionDetailSchema),
  /**
   * Queues the missing and damaged files of the named targets (or the named files) for download
   * into the first writable model root, one at a time, and answers at once; progress and ends
   * arrive as `models.download` events. A file that is present or queued is skipped.
   * `NOT_FOUND` for an unknown target or file; `CONFLICT` with `details.reason` `no-model-root`
   * (no writable root) or `low-disk` (the files do not fit), `stopping`.
   */
  download: base.input(ModelDownloadInputSchema).output(ModelDownloadResultSchema),
  /**
   * Installs the file of a Hugging Face repo the «Дифузія» catalog lists as running: writes the record of it, registers the model it makes
   * and queues its file with the family's missing parts on the one chain (as `download` does). `revision` is the commit the page was read
   * at; a repo that moved on since is refused. One file per repo.
   * `CONFLICT` with `details.reason` `stale` (the repo moved on), `installed` (another file of the repo is installed: remove it first),
   * `not-runnable` (the file does not run), `gated` (the repo asks a token), and the reasons of `download`; `NOT_FOUND` for a file the repo lacks.
   */
  install: base.input(ModelInstallInputSchema).output(ModelInstallResultSchema),
  /**
   * Stops the queued and running downloads (a `.part` stays for the next try) and answers what was stopped: `{ target }`
   * (a model id) only that model's, no input every one; `{ file }` (role and variant) only that file. A target's files are stopped together, the other models' (and the other files of a model, with `file`) keep their turn.
   */
  cancelDownload: base.input(ModelCancelInputSchema.optional()).output(ModelCancelResultSchema),
  /**
   * Every file on the studio's download chain right now, of the three queues (`models.download`, `loras.download`,
   * `llm.download`): what is queued and the one that runs, with its progress. The top bar's downloads icon reads it for its
   * first paint; the events carry the rest. Any host: names and sizes only.
   */
  downloads: base.output(ActiveDownloadsSchema),
  /**
   * The downloads that ended without their file, of the three queues: `failed` are the failures the studio keeps (the newest 30,
   * gone when the studio stops; queueing the file again or `dismissFailed` ends one), and `leftovers` are the `.part` files of
   * downloads that stopped (a cancel, the studio closing) and lie on disk with nothing working on them: the file it was for, the
   * bytes it holds and, for a model's file, the size to come. Only the studio's own `.part` files in its download root count. A
   * leftover resumes by queueing the file again (`models.download`, `loras.download`, `llm.download`) and goes with
   * `deleteLeftover`; nothing is swept by itself. Any host: names and sizes only, no path.
   */
  endedDownloads: base.output(EndedDownloadsSchema),
  /** Forgets one kept failure (its file is not touched); idempotent. PC-only. */
  dismissFailed: base.input(DownloadFileRefSchema).output(FailedDismissedSchema),
  /**
   * Deletes the `.part` of a stopped download and answers the bytes it held. `NOT_FOUND` when the file has no leftover (none
   * on disk, or not a file the studio downloads); `CONFLICT` `downloading` while the file is queued or downloading. It
   * deletes the studio's own partial file only, never another model root's. PC-only.
   */
  deleteLeftover: base.input(DownloadFileRefSchema).output(LeftoverDeletedSchema),
  /**
   * Deletes a model's downloaded files: every variant on disk that the studio downloaded and no other
   * installed model (or queued download) needs (a shared encoder or VAE stays while one user is left). Files go to the holding
   * folder; `undoDelete` brings them back for 60 s. Comfy Desktop's folders and hand-placed files are never touched. `CONFLICT`
   * `busy` while a queued or running job needs a file that would go; `downloading` while a file of the model itself is queued or
   * downloading; `nothing-to-delete` when none is the studio's to remove. PC-only.
   */
  delete: base.input(ModelDeleteInputSchema).output(DeletedSchema),
  /**
   * Deletes one file of «Файли»: a file another model needs stays, unless `force`, which removes it and names the
   * models it breaks in `broken`. Same hold, same refusals as `delete`. PC-only.
   */
  deleteFile: base.input(ModelDeleteFileInputSchema).output(DeletedSchema),
  /**
   * Opens the folder of the model's main weights file (the chosen variant's when several are here) in Explorer, the way
   * `loras.openFolder` and `llm.openFolder` do. `NOT_FOUND` for an unknown model or one whose own weights
   * are not here. With `{ drop: 'checkpoints' | 'diffusion_models' }` it opens the folder a model file of his own is dropped into, in the first
   * writable root, made when absent (`CONFLICT` `no-model-root` with none). PC-only, and his: it opens a window on his screen.
   */
  openFolder: base.input(ModelOpenFolderInputSchema).output(OpenedSchema),
  /**
   * Shows one model file of any local catalog in Explorer, selected: the file is found in the studio's models folder the way its
   * catalog's delete finds it. `NOT_FOUND` for a file that is not on disk there. PC-only, and his: it opens a window on his screen;
   * agents are refused.
   */
  revealFile: base.input(ModelRevealFileInputSchema).output(z.object({ path: PathPairSchema })),
  /** Brings a delete back byte for byte while its hold lasts; `NOT_FOUND` after the window, `CONFLICT` `occupied` when the path was taken. PC-only. */
  undoDelete: base.input(UndoDeleteInputSchema).output(UndoneSchema),
};

/** `llm.*`: the helper's models, the GGUF hub, downloads, and deleting a model the studio downloaded. */
export const llmProcedures = {
  /** The model ids the configured server lists (`GET /models`); `LLM_UNAVAILABLE` when it is down. */
  models: base.output(LlmModelsSchema),
  /**
   * Takes a call to the local LLM off the queue: a waiting one is dropped before it runs, a running
   * one has its HTTP call aborted; the caller of `prompt.correct` / `prompt.describe` then gets `CANCELLED`.
   * Idempotent: `cancelled: false` when the task already ended, is only cooling down (`releasing`) or is unknown.
   */
  cancel: base.input(LlmCancelInputSchema).output(LlmCancelResultSchema),
  /**
   * The GGUF catalog for the helper: the studio's shortlist and allow-listed authors, or with `search` (3-60
   * characters) a wide search over all of Hugging Face. Every repo carries the memory fit for this PC; repos the
   * background fill has not read yet have only the listed facts. Any host.
   */
  hubList: base.input(LlmHubListInputSchema).output(LlmHubListSchema),
  /**
   * The counts of the filter popover for that list: per field the values with how many repos have each, under the
   * filters, the installed-only choice, the wide `search` and the narrowing text in force (every other field applied). `field` +
   * `all: true` asks one field's whole list; without a GPU reading the `memory` facet is left out. Any host.
   */
  hubFacets: base.input(LlmHubFacetsInputSchema).output(z.array(FacetSchema)),
  /**
   * One repo in full: README, every picture, every quant and the vision projectors with their fit.
   * `NOT_FOUND` for a repo neither the catalog nor a recent search listed; `CONFLICT` `details.reason` `offline` |
   * `rate-limited` | `gated` when nothing is cached and Hugging Face cannot be reached. Any host.
   */
  hubDetail: base.input(LlmHubDetailInputSchema).output(LlmHubDetailSchema),
  /**
   * Queues one quant (and, after the first quant of a repo, its vision projector) on the studio's one download chain
   * and answers at once; `llm.download` events carry the rest. A file already present or queued queues nothing. A quant split in
   * parts is one: every part that is not here is queued (the first part is the model). A newer revision of an installed file
   * is fetched beside it and takes its place once verified, the old one going to the holding folder (its undo); the old file stays
   * if the download fails, and it is never touched unless the studio can prove it downloaded it.
   * `NOT_FOUND`; `CONFLICT` `details.reason` `split` (a part is not offered) | `outdated` (the old file is not the studio's to move) | `active-llm` | `busy` | `path` | `no-model-root` | `low-disk` |
   * `stopping` | `offline` | `rate-limited`. A download never activates the model. PC-only.
   */
  download: base.input(LlmDownloadInputSchema).output(LlmDownloadResultSchema),
  /** Stops one queued or running GGUF download (a `.part` stays); idempotent. PC-only. */
  cancelDownload: base.input(LlmDownloadCancelInputSchema).output(LlmDownloadCancelResultSchema),
  /** The models on this PC (a quant each, hand-placed ones too) with parameters, memory need and fit. Any host. */
  installed: base.output(LlmInstalledListSchema),
  /** Where the helper's server stands now (state, model, device, port, why a start failed). Any host. */
  server: base.output(LlmServerStatusSchema),
  /**
   * «Спробувати знову»: forgets a failed start and queues a `load` lease that starts the studio's llama-server afresh;
   * answers the status at once, `llm.server` events follow. `CONFLICT` while the source is `external`. PC-only.
   */
  restart: base.output(LlmServerStatusSchema),
  /** Opens the folder of the model `id` (or the models' folder) in Explorer. PC-only. */
  openFolder: base.input(LlmOpenFolderInputSchema).output(OpenedSchema),
  /**
   * Deletes an installed GGUF model the studio downloaded: its file, and its projector unless another quant
   * (or a queued download) pairs it, to the holding folder (`undoDelete` for 60 s). A hand-placed file stays
   * (`nothing-to-delete`). A quant that is a model's chosen one, or the assistant's, goes too: the choice moves to the nearest smaller
   * quant of the model that stays, else the nearest larger, else (the last one) it is cleared, and `undoDelete` puts it back unless it
   * was changed since. A server idle on the file is ended first; a call running on it refuses `busy`. PC-only.
   */
  delete: base.input(LlmDeleteInputSchema).output(DeletedSchema),
  /**
   * Deletes one file of the «LLM» catalog by its installed id — a vision file (projector), which is no model of its own: it stays
   * (`nothing-to-delete`, `kept` naming the quants that pair it) unless `force`, which removes it and names the quants that lose their
   * vision in `broken`. Same holding folder, refusals and undo as `delete`. PC-only.
   */
  deleteFile: base.input(LlmDeleteFileInputSchema).output(DeletedSchema),
  /** Brings a delete back byte for byte while its hold lasts; `NOT_FOUND` after the window, `CONFLICT` `occupied` when the path was taken. PC-only. */
  undoDelete: base.input(UndoDeleteInputSchema).output(UndoneSchema),
};

/** `helpers.*`: the catalog of helper models (upscalers, cut-outs, preview decoders), their downloads and deletes. */
export const helpersProcedures = {
  /**
   * ONE page of the helper models, the kinds one after another (short lists first): the seed, the lists of OpenModelDB, Hugging Face
   * and GitHub (cached, the last list kept offline) and the files in the model folders, each row with its licence, its file's state
   * and the reason it cannot be installed or run. Any host.
   */
  list: base.input(HelperListInputSchema).output(HelperListSchema),
  /** The counts of the filter popover for that list: kind, licence, scale, architecture and tag. Any host. */
  facets: base.input(HelperFacetsInputSchema).output(z.array(FacetSchema)),
  /** One row with the text its source wrote. `NOT_FOUND` for an id nothing lists. Any host. */
  detail: base.input(HelperRowInputSchema).output(HelperDetailSchema),
  /**
   * Queues the row's file on the studio's one download chain and answers at once; `helpers.download` events carry the rest. A file
   * that is here or queued queues nothing. `NOT_FOUND`; `CONFLICT` `details.reason` `engine-unreadable` | `no-direct-file` |
   * `not-a-model` (the row's own reason) | `no-model-root` | `low-disk` | `stopping`. A download never picks the model. PC-only.
   */
  download: base.input(HelperRowInputSchema).output(HelperDownloadResultSchema),
  /** Stops one queued or running helper download, or every one without an id (a `.part` stays); idempotent. PC-only. */
  cancel: base.input(HelperCancelInputSchema).output(HelperCancelResultSchema),
  /** Opens the folder of a kind in the first writable model root in Explorer. PC-only. */
  openFolder: base.input(HelperOpenFolderInputSchema).output(OpenedSchema),
  /**
   * Deletes a helper model the studio downloaded: its file moves to the holding folder, `undoDelete` brings it back for 60 s. A file
   * placed by hand stays (`nothing-to-delete`); a queued or running job that runs it refuses (`busy`), and so does a queued or running
   * download of it (`downloading`). A pick that named it falls back to the default. PC-only.
   */
  delete: base.input(HelperDeleteInputSchema).output(DeletedSchema),
  /** Brings a delete back byte for byte while its hold lasts; `NOT_FOUND` after the window, `CONFLICT` `occupied` when the path was taken. PC-only. */
  undoDelete: base.input(UndoDeleteInputSchema).output(UndoneSchema),
};
