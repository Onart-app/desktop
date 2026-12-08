import { holdsOwnWeights } from '@onart/contracts';

import type { Manifest } from '@onart/contracts';
import type { ModelFilesRoutes } from './model-files.ts';
import type { ServicesContext } from './model-services.ts';
import type { EventBus, FilePresence } from '@onart/core';
import type { Logger } from 'pino';

/** What {@link endFailedInstalls} reads and acts on. */
interface FailedInstallsDeps {
  readonly bus: Pick<EventBus, 'subscribe'>;
  /** The records of the checkpoints installed from Hugging Face: whether a model has one, and ending it with its model. */
  readonly installs: {
    isInstalled(id: string): boolean;
    uninstall(id: string): Promise<void>;
  };
  /** The registered manifest of a model, as the adapters wrote it. */
  readonly manifestOf: (id: string) => Manifest | undefined;
  /** Which files of the model are on this PC or queued. */
  readonly presence: (manifest: Manifest) => Promise<readonly FilePresence[]>;
  /** Stops the files of the model that are still queued. */
  readonly cancel: (target: string) => Promise<unknown>;
  readonly log: Pick<Logger, 'warn'>;
}

/** Whether any file of the model that holds its own weights is on this PC. */
const holdsWeights = (manifest: Manifest, present: readonly FilePresence[]): boolean =>
  present.some((file) => file.present && holdsOwnWeights(manifest.catalog?.roles, file.role));

/** What the studio's services hold of the installs: the bus, the registry, the records and the log. */
type InstallsContext = Pick<ServicesContext, 'bus' | 'registered' | 'localModels' | 'log'>;

/** {@link endFailedInstalls} over the studio's services and its model-file routes; nothing without records of installed checkpoints. */
export function endFailedInstallsOf(
  context: InstallsContext,
  modelFiles: Pick<ModelFilesRoutes, 'presence' | 'cancelDownload'>,
): void {
  const { localModels } = context;
  if (localModels === undefined) {
    return;
  }
  endFailedInstalls({
    bus: context.bus,
    installs: localModels,
    manifestOf: (id) => context.registered.get(id)?.manifest,
    presence: (manifest) => modelFiles.presence(manifest),
    cancel: (target) => modelFiles.cancelDownload({ target }),
    log: context.log,
  });
}

/**
 * Ends the record of a checkpoint installed from Hugging Face when a file of its download failed and none of its own weights landed: the model
 * leaves the list and its repo is offered again as a repo, with nothing of the install left (the downloader removes the folders it made). A
 * checkpoint whose weights are here keeps its record, so a part that failed is fetched again by the button.
 */
function endFailedInstalls(deps: FailedInstallsDeps): void {
  const ending = new Set<string>();
  const end = async (id: string): Promise<void> => {
    const manifest = deps.manifestOf(id);
    if (manifest === undefined || holdsWeights(manifest, await deps.presence(manifest))) {
      return;
    }
    await deps.cancel(id);
    await deps.installs.uninstall(id);
  };
  deps.bus.subscribe((event) => {
    if (event.type !== 'models.download' || event.data.state !== 'failed') {
      return;
    }
    const { target } = event.data;
    if (!deps.installs.isInstalled(target) || ending.has(target)) {
      return;
    }
    ending.add(target);
    void end(target)
      .catch((error: unknown) => {
        deps.log.warn({ err: error }, 'cannot end the record of a failed install');
      })
      .finally(() => {
        ending.delete(target);
      });
  });
}
