import type { LlmStartFailure } from '@onart/contracts';

// Failure words: what a llama-server start that did not work says in `llm.log`, read from the run's own
// log offset, turned into the reasons the SPA words. A table of patterns, tried in order: the first that matches wins.
// English stays in the log; the Ukrainian words are the SPA's.

const TABLE: readonly (readonly [LlmStartFailure, RegExp])[] = [
  // before everything: an allocation that did not fit ends in «failed to load model» too
  [
    'out-of-memory',
    /out of memory|cudamalloc failed|(?:failed|unable) to allocate (?:cuda|cpu|vulkan|buffer)/i,
  ],
  ['unknown-architecture', /unknown model architecture/i],
  // a projector that would not load: the model itself was fine, so this comes before «failed to load model»
  [
    'vision',
    /(?:fail|error|unable|cannot|can't)[^\n]*(?:mmproj|clip|multimodal|projector)|(?:mmproj|clip_model_loader|clip_init)[^\n]*(?:fail|error|invalid|unsupported)/i,
  ],
  [
    'broken-file',
    /failed to load model|invalid magic|not a valid gguf|failed to read magic|unexpected end of file|data is not within the file bounds|gguf_init_from_file[^\n]*(?:fail|invalid|bad)/i,
  ],
  [
    'ports-busy',
    /couldn't bind|failed to bind|address already in use|only one usage of each socket address/i,
  ],
];

/**
 * The reason a start failed, read from the log text of that run; `undefined` when the log names none (the caller says
 * `timeout` when the server never answered, else `other`). `crashed` and `timeout` are never found here: the lifecycle
 * decides them from the crash count and the clock.
 */
export function classifyStartFailure(log: string): LlmStartFailure | undefined {
  return TABLE.find(([, pattern]) => pattern.test(log))?.[0];
}
