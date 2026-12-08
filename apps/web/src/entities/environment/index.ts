// The environment entity: what the SPA knows of the engine's install and sync: the wizard's steps and their state, the
// words of a failed start, the environment view the settings section draws and the readiness view every screen reads.

export {
  actInputOf,
  installFailed,
  environmentView,
  needsAttention,
  queueBusy,
  restartAfterStop,
  statusNote,
  versionMarkOf,
} from './environment-view.ts';
export type { EnvironmentView } from './environment-view.ts';
export { engineEndedText } from './engine-moved.ts';
export { useEngineQueue } from './engine-queue.ts';
export { useEngineStart, useWaitingStart } from './use-engine-start.ts';
export { WAY_WORDS } from './failure-words.ts';
export { useCatalogBanner, useEnvironment, useHardware, useHardwareReport } from './queries.ts';
export { noEngine, readinessOf, readinessText } from './readiness.ts';
export type { Readiness } from './readiness.ts';
export { useEngineMissingFor } from './engine-guard.ts';
export {
  useWizardStore,
  WIZARD_STEPS,
  wizardRecord,
  wizardResumeStep,
  wizardSeen,
} from './wizard-store.ts';
export type { WizardStep } from './wizard-store.ts';
export { default as CHardwareBanner } from './c-hardware-banner/index.vue';
export { bannerOf, hardwareActSection } from './hardware.ts';
export { failureReportOf, llamaLineOf, llamaView } from './llama-view.ts';
export type { LlamaView } from './llama-view.ts';
