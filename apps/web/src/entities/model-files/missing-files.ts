import { isRecord, LOCAL_VARIANT_ID } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  fileLabelsText,
  variantLabel,
  isLoopbackHost,
  modelFilesMissingText,
  refusalData,
  roleWord,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { ModelTargetFiles } from '@onart/contracts';

/**
 * A model file the studio could not find when it refused a door (`generate.submit` or `postprocess.run`, `CONFLICT`,
 * `details.reason` `model-files`).
 */
export interface MissingModelFile {
  role: string;
  /** The variant id the job would load; absent for a procedure's file, which has one. */
  variant?: string | undefined;
  /** The file name the engine would look for. */
  name: string;
}

/** What the refusal names: the model (a procedure's kind for a procedure) and its missing files. */
export interface MissingModelFiles {
  model: string;
  files: MissingModelFile[];
}

const isMissingFile = (value: unknown): value is MissingModelFile =>
  isRecord(value) &&
  typeof value.role === 'string' &&
  (value.variant === undefined || typeof value.variant === 'string') &&
  typeof value.name === 'string';

/**
 * Reads the studio's refusal of a door whose chosen model file, or procedure file, is not on disk from the failed call's `data`
 * (the studio's `details`: `{ reason: 'model-files', model, files: [{ role, variant?, name }] }`), never from its English line.
 * Null for any other failure.
 */
export function missingModelFiles(error: unknown): MissingModelFiles | null {
  const data = refusalData(error);
  if (!isRecord(data) || data.reason !== 'model-files' || typeof data.model !== 'string') {
    return null;
  }
  const files = Array.isArray(data.files) ? data.files.filter(isMissingFile) : [];
  return files.length === 0 ? null : { model: data.model, files };
}

/**
 * The files as the toast names them: each variant's label («INT4», from the file listing, which knows it), else the file's role
 * («кодувальник тексту») when the listing is not at hand, never the file's name; a label said twice (the diffusion model and the VAE
 * both BF16) is said once. The labels are the readiness view's (`entities/environment`).
 */
export function missingLabel(
  missing: MissingModelFiles,
  listing: readonly ModelTargetFiles[] | undefined,
): string {
  const labels = missing.files.map((file) => {
    const variant = listing
      ?.find((target) => target.id === missing.model)
      ?.files.find((one) => one.role === file.role && one.variant?.id === file.variant)?.variant;
    return variant === undefined ? roleWord(file.role) : variantLabel(variant);
  });
  return fileLabelsText(labels);
}

/** Whether every file the refusal names is one the user placed in his folders: nothing of it can be downloaded, the file has to come back. */
export const onlyLocalFiles = (missing: MissingModelFiles): boolean =>
  missing.files.every((file) => file.variant === LOCAL_VARIANT_ID);

/**
 * The toast of a refusal for lack of a model file: «Бракує файлу моделі: INT4», and, when a matrix had sent `sent` of its `total`
 * requests before the refusal, that fact first («Надіслано 2 із 6. Бракує файлу моделі: INT4»): the frames that went are made, and the
 * user reads both. A refusal that names only files of his own (`local`, `onlyLocalFiles`) says «Файл зник із теки» instead, whatever the label.
 */
export function missingFilesText(
  missing: string,
  progress?: { sent: number; total: number },
  local = false,
): string {
  const refusal = local
    ? w().web.shared.lib.engineWords.localFileGone
    : modelFilesMissingText(missing);
  return progress === undefined
    ? refusal
    : w().web.entities.modelFiles.sentOf(String(progress.sent), String(progress.total), refusal);
}

/** How long the toast waits for the file listing (the first answer reads the model roots) before it names the roles instead of the variants. */
const LISTING_WAIT_MS = 1500;

/**
 * `(missing) => label`: the words that name the files of a refusal ({@link missingLabel}) by the file listing (the cached one, else fetched;
 * the user has usually not opened «Моделі» in this page load), or by the files' roles when the listing is not there in time.
 */
export function useMissingLabel(): (missing: MissingModelFiles) => Promise<string> {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  async function listing(): Promise<ModelTargetFiles[] | undefined> {
    let timer: number | undefined;
    const wait = new Promise<undefined>((resolve) => {
      timer = window.setTimeout(resolve, LISTING_WAIT_MS);
    });
    try {
      return await Promise.race([
        queryClient.query({ ...orpc.models.files.queryOptions(), staleTime: 'static' }),
        wait,
      ]);
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
  return async (missing) => missingLabel(missing, await listing());
}

/**
 * The toast of a refusal for lack of model files, with its way out: `show(missing)` words the files (`useMissingLabel`) and, on the PC,
 * offers «Завантажити», which queues the files of the model, or procedure, the refusal names (`models.download`); progress shows where
 * downloads show. Another device gets the fact and «Лише з ПК». A refusal that names only files of his own says «Файл зник із теки» and offers nothing. Call it in `setup`.
 */
export function useMissingFilesToast(): (missing: MissingModelFiles) => Promise<void> {
  const { client } = useStudioApi();
  const label = useMissingLabel();
  async function fetchFiles(model: string): Promise<void> {
    try {
      await client.models.download({ targets: [model] });
    } catch {
      showToast({ text: w().common.downloadFailed, failed: true });
    }
  }
  return async (missing) => {
    const local = onlyLocalFiles(missing);
    const text = missingFilesText(await label(missing), undefined, local);
    if (local) {
      // his own file: nothing to fetch, so no offer and no «Лише з ПК»
      showToast({ text });
      return;
    }
    if (!isLoopbackHost(window.location.hostname)) {
      showToast({ text: w().common.withPcOnly(text) });
      return;
    }
    showToast({
      text,
      action: {
        label: w().common.download,
        run: () => {
          void fetchFiles(missing.model);
        },
      },
    });
  };
}
