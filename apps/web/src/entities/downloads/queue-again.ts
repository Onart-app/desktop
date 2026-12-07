import type { useStudioApi } from '../../shared/api/index.ts';
import type { ActiveDownload, HelperId } from '@onart/contracts';

type ModelFile = Extract<ActiveDownload, { catalog: 'models' }>;

/** What queues files again, by catalog: a model's files (its `target`, `role` and `variant`), one LoRA file for the adapter it was queued for, one GGUF file, one helper model. */
export type QueueAgain =
  | {
      catalog: 'models';
      files: readonly (Pick<ModelFile, 'target' | 'role'> & { variant?: string | undefined })[];
    }
  | { catalog: 'loras'; repo: string; path: string; model: string | undefined }
  | { catalog: 'llm'; repo: string; path: string }
  | { catalog: 'helpers'; id: HelperId };

/**
 * Queues files again through the `*.download` call of their catalog (the same call the catalogs' own buttons make; a `.part` resumes).
 * A LoRA file without the adapter it was queued for cannot be queued, and says so by throwing, for the caller to show or to keep out of
 * reach (`canRetry`).
 */
export async function queueAgain(
  client: ReturnType<typeof useStudioApi>['client'],
  what: QueueAgain,
): Promise<void> {
  if (what.catalog === 'models') {
    const files = what.files.map(({ target, role, variant }) => ({
      target,
      role,
      ...(variant === undefined ? {} : { variant }),
    }));
    await client.models.download({ files });
  } else if (what.catalog === 'loras') {
    if (what.model === undefined) {
      throw new Error('no model to queue the file for');
    }
    await client.loras.download({ model: what.model, repo: what.repo, path: what.path });
  } else if (what.catalog === 'helpers') {
    await client.helpers.download({ id: what.id });
  } else {
    await client.llm.download({ repo: what.repo, path: what.path });
  }
}
