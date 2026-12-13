import { makeHttpsStatus } from './https-status.ts';

import type { StudioAppOptions } from './create-app.ts';
import type { LanControl } from './lan-control.ts';
import type { WireContext } from './wire.ts';

/** The overrides the model, hub and storage services read: the installer, the model roots, both hubs, the delete's undo window, the folder moves and the engine's follow of its pin. */
export type ModelServicesOverrides = Pick<
  WireContext,
  | 'installer'
  | 'models'
  | 'hub'
  | 'helpers'
  | 'deletion'
  | 'folderMeter'
  | 'moveFiles'
  | 'followEnginePin'
>;

/** What a test may replace under `wire`, from the app's options and the port the listener got. */
export const wireOverrides = (
  options: StudioAppOptions,
  lan: Pick<LanControl, 'port' | 'name' | 'httpsPort' | 'httpsFace' | 'tls' | 'isOpen' | 'notice'>,
): Pick<
  WireContext,
  | 'adapters'
  | 'gpu'
  | 'hardware'
  | 'templates'
  | 'memory'
  | 'processes'
  | 'timers'
  | 'now'
  | 'loras'
  | 'revealer'
  | 'folderOpener'
  | 'installer'
  | 'models'
  | 'hub'
  | 'helpers'
  | 'material'
  | 'deletion'
  | 'llm'
  | 'mcp'
  | 'followEnginePin'
  | 'network'
  | 'missingFiles'
  | 'folderMeter'
  | 'moveFiles'
  | 'storage'
  | 'update'
  | 'https'
> => ({
  adapters: options.adapters,
  gpu: options.gpu,
  hardware: options.hardware,
  templates: options.templates,
  memory: options.memory,
  processes: options.processes,
  timers: options.timers,
  now: options.now,
  loras: options.loras,
  revealer: options.revealer,
  folderOpener: options.folderOpener,
  installer: options.installer,
  models: options.models,
  hub: options.hub,
  helpers: options.helpers,
  material: options.material,
  deletion: options.deletion,
  llm: options.llm,
  mcp: options.mcp,
  followEnginePin: options.followEnginePin,
  missingFiles: options.missingFiles,
  folderMeter: options.folderMeter,
  moveFiles: options.moveFiles,
  storage: options.storage,
  update: options.update,
  https: makeHttpsStatus({
    identity: lan.tls.identity,
    checks: lan.tls.checks,
    port: lan.httpsPort,
    problem: () => lan.httpsFace().problem,
    lanName: lan.name,
    interfaces: options.interfaces,
  }),
  network: {
    listeningPort: lan.port,
    lanName: lan.name,
    lan: lan.isOpen,
    notice: lan.notice,
    https: lan.httpsFace,
    interfaces: options.interfaces,
  },
});
