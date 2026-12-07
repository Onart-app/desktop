// In-memory fakes of the llm-runtime ports, gathered for the module's tests and, through
// `core/testing`, for the server's.
export { ggufBytes, modelHeader, modelPairs, projectorHeader } from './gguf-bytes.ts';
export { makeFakeLlama, makeSteppedTime } from './fake-llama.ts';

export {
  makeMemoryLlmFiles,
  makeMemoryLlmHashCache,
  makeMemoryLlmLoads,
  makeMemoryLlmOrigins,
  makeMemoryLlmRecords,
} from './memory.ts';
export { sha256OfText } from '../../system/testing/index.ts';
export type { MemoryLlmFiles } from './memory.ts';
export {
  GEMMA,
  QWEN,
  SUPERVISOR_EXE,
  SUPERVISOR_LOG,
  SUPERVISOR_PORTS,
  failedWith,
  flush,
  makeSupervisorWorld,
} from './supervisor-world.ts';
