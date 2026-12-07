import type { StudioConfig } from './config.ts';

/** The sections of the config `settings.set` edits (and the studio reads at each use): what a change replaces in the config in force. */
export type LiveSections = Pick<
  StudioConfig,
  | 'llm'
  | 'allowedHosts'
  | 'network'
  | 'ports'
  | 'paths'
  | 'devices'
  | 'models'
  | 'agent'
  | 'access'
  | 'history'
  | 'keys'
  | 'previews'
  | 'helpers'
  | 'engine'
  | 'prompts'
  | 'remote'
  | 'storage'
  | 'sourceKeys'
  | 'update'
  | 'cloud'
>;

/** The editable sections of `config`, nothing else: the rest (data dir, listener facts) is fixed at start. */
export const liveSections = (config: LiveSections): LiveSections => ({
  llm: config.llm,
  allowedHosts: config.allowedHosts,
  network: config.network,
  ports: config.ports,
  paths: config.paths,
  devices: config.devices,
  models: config.models,
  agent: config.agent,
  access: config.access,
  history: config.history,
  keys: config.keys,
  previews: config.previews,
  helpers: config.helpers,
  engine: config.engine,
  prompts: config.prompts,
  remote: config.remote,
  storage: config.storage,
  sourceKeys: config.sourceKeys,
  update: config.update,
  cloud: config.cloud,
});
