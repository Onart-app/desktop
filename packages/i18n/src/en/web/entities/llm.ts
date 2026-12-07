import { frame } from './frame.ts';
import { memory } from './memory.ts';
import { modelFiles } from './model-files.ts';

import type { llm as ukSibling } from '../../../uk/web/entities/llm.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/llm`. */
export const llm = {
  checkLine: {
    noConnection: 'No connection',
    only: (id: string): string => `Connected: ${id}`,
    listed: (models: string): string => `Connected, ${models}`,
  },
  startFailures: {
    'out-of-memory': 'Not enough VRAM',
    'unknown-architecture': 'llama.cpp does not know this model',
    'broken-file': 'The model file is damaged',
    vision: 'Could not load vision',
    'ports-busy': 'Ports are busy',
    timeout: 'Did not start in time',
    crashed: 'The model stopped with an error',
    other: 'Did not start',
  },
  refusals: {
    split: 'The repository lacks part of the file',
    notFound: 'Model not found',
    noDetail: 'No such model',
  },
  shared: {
    all: 'All',
    author: 'Author',
    maker: 'Maker',
    license: 'License',
    size: frame.params.size,
    memory: memory.offer.window,
    popular: 'Popular',
    liked: 'Liked',
    fresh: 'Newest',
  },
  fields: {
    family: 'Family',
    quant: 'Quant',
    context: 'Context',
    vision: 'Vision',
    contextAny: 'Any',
    visionYes: 'With vision',
  },
  fileState: {
    unsupported: 'not supported',
  },
  helperCell: {
    noModels: 'No models',
    checking: 'Checking…',
    serverListsNone: 'The server listed no models',
    noServerConnection: 'No connection to the server',
    notSetUp: 'The assistant is not set up',
    failed: (assistant: string): string => `${assistant} did not start`,
    failedWhy: (assistant: string, why: string): string => `${assistant} did not start: ${why}`,
  },
  helperChoice: {
    notChanged: 'Model not changed',
    picked: (name: string): string => `Assistant: ${name}`,
    external: 'Assistant: other server',
    studio: 'Assistant: the studio model',
  },
  hub: {
    notAssistant: {
      embedding: 'Not an assistant: embeddings',
      speech: 'Not an assistant: speech',
    },
    needsEngine: (mark: string): string =>
      `${mark}: the architecture is newer than the engine: the model will load after it is updated`,
    noChat: (word: string): string =>
      `${word}. The model cannot chat, so it cannot be chosen as the helper`,
    contextUpTo: (context: string): string => `up to ${context} of context`,
    vision: 'vision',
  },
  installed: {
    state: {
      failed: 'did not start',
      starting: memory.engine.starting,
      waiting: frame.job.state.waitingGpu,
    },
    broken: modelFiles.state.damaged,
    changed: 'changed',
    noEngine: 'No llama.cpp',
    fromHub: 'from Hugging Face',
  },
  params: {
    temperature: 'Temperature',
    repeats: 'Repeats',
    recommendedGeneral: 'Recommended: general',
    recommendedFor: (family: string): string => `Recommended for ${family}`,
  },
  row: {
    params: (value: string): string => `Parameters: ${value}`,
    author: (name: string): string => `Author: ${name}`,
    contextHint: (context: string): string => `Context: up to ${context}`,
    quants: (count: string): string => `Quants: ${count}`,
    quant: (name: string): string => `Quant: ${name}`,
    architecture: (name: string): string => `Architecture: ${name}`,
    seesImages: 'Sees images',
    paramsChanged: (context: string): string =>
      `Parameters: ${context} of context, other values changed`,
    unreadable: 'Damaged: the file header could not be read',
  },
} satisfies Words<typeof ukSibling>;
