// The light entry, `@onart/contracts/light`: what the shell's sources take from the contract, exported from the files that own
// it, so a program that needs a port number or a record's schema does not evaluate the oRPC contract of the whole API (the
// barrel, `index.ts`, costs about twice as much to load). A name here is the same value the barrel exports; add one when a
// light client needs it, and keep to names whose files do not import the API contract.
export {
  CLIENT_HEADER,
  DEFAULT_ENGINE_PORT,
  DEFAULT_SERVER_PORT,
  isReservedPort,
} from './constants.ts';
export { LEAD_LLM_PORT, RESERVED_PORTS, RPC_PREFIX, SHELL_CLIENT_NAME } from './constants.ts';
export { dataKeyOfPath } from './data-key.ts';
export { ErrorPayloadSchema } from './errors.ts';
export { INSTALL_FOLDERS_FILE, PROGRAM_FOLDER } from './install-folders.ts';
export { MAX_FRAMES_PER_CALL } from './frame.ts';
export { FrameIdSchema } from './ids.ts';
export { isRecord } from './is-record.ts';
export { framesOf, progressFraction, queueHasWork, spellFraction } from './job.ts';
export { canUnload, ShellRecordSchema } from './memory.ts';
export { WindowsAbsolutePathSchema } from './paths.ts';
export { isSameProcess } from './process-identity.ts';
export { DEV_APP_ID, DEV_PRODUCT_NAME, PRODUCT_APP_ID, PRODUCT_NAME } from './product.ts';
export { rpcLinkFetch } from './rpc-fetch.ts';
export { NetworkPortSchema } from './settings.ts';
export { keepsOffSystemDrive } from './system-drive.ts';
export { HealthSchema, LaunchFailureDetailsSchema, parseStudioRecord } from './system.ts';
export {
  isHandedOver,
  UPDATE_FOLDER,
  UPDATE_INSTALLER_ARGS,
  UPDATE_RECORD_FILE,
  UpdateRecordSchema,
  UpdateWaitSchema,
} from './update.ts';
export type { UpdateRecord } from './update.ts';
export { LookSchema } from './ui.ts';
