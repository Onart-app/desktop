// The model architectures the studio's llama-server can run (the catalog's «Потрібне оновлення рушія»), and which of them
// load but do not chat.

import type { GgufFacts, LlamaEngine, NotAssistant } from '@onart/contracts';

/** The llama.cpp build whose architecture names {@link ENGINE_ARCHITECTURES} lists. */
export const ARCHS_BUILD = 12327;

/**
 * The `general.architecture` names `LLM_ARCH_NAMES` holds in `src/llama-arch.cpp` of llama.cpp build b12327 ({@link ARCHS_BUILD}),
 * in the source's order, without `clip` (the projector's, which is no model) and `(unknown)`. llama-server has no list to ask for,
 * so the literal stays; a running build newer than it turns a name it lacks into no mark (`engineRuns`), and a capture of the new
 * build's file replaces the literal and the build.
 */
const ENGINE_ARCHITECTURES: ReadonlySet<string> = new Set(
  `
  llama llama4 deci falcon grok gpt2 gptj gptneox mpt baichuan starcoder refact bert modern-bert nomic-bert
  nomic-bert-moe neo-bert jina-bert-v2 jina-bert-v3 eurobert bloom stablelm qwen qwen2 qwen2moe qwen2vl sensenova_u1
  qwen3 flint qwen3moe clover_moe qwen3next qwen3vl qwen3vlmoe qwen35 qwen35moe clef vllm-decision2 qwen4exp phi2 phi3
  phimoe plamo plamo2 plamo3 codeshell orion internlm2 minicpm minicpm3 gemma gemma2 gemma3 gemma3n gemma4
  gemma4-assistant gemma-embedding gemma-embedding2 starcoder2 mamba mamba2 maple jamba falcon-h1 xverse command-r
  cohere2 cohere2moe dbrx olmo olmo2 olmoe muse-glimmer muse-spark openelm arctic deepseek deepseek2 deepseek2-ocr
  deepseek32 deepseek4 deepseek41 xing4_0 chatglm glm4 glm4moe glm-dsa bitnet t5 t5encoder jais jais2 nemotron
  nemotron_h nemotron_h_moe metis16 exaone exaone4 exaone-moe rwkv6 rwkv6qwen2 rwkv7 arwkv7 granite granitemoe
  granitehybrid graniteswitch granite_swa chameleon wavtokenizer-dec plm bailingmoe bailingmoe2 bailingmoe3 dots1
  dots3note arcee afmoe laguna ernie4_5 ernie4_5-moe hunyuan-moe hunyuan-dense hunyuan_vl hy_v3 hy_v4 smollm3 gpt-oss
  lfm2 lfm2moe lfm3 dream smallthinker llada llada-moe seed_oss grovemoe apertus minimax-01 hrm_text limite minimax-m2
  minimax-m3 cogvlm rnd1 pangu-embedded mistral3 eagle3 dflash mistral4 mistral-large4 paddleocr mimo2 step35 spark2_5
  llama-embed maincoder maion-coder kimi-linear kimi-k3 kimi-k31 glm5-next talkie mellum nanbeige qwen3tts pockettts
  k2-horizon beam kolibri1 ricursive
  `
    .trim()
    .split(/\s+/),
);

/**
 * The architectures of the literal that a build did not know yet: each name with the newest build that does not have it, found by
 * reading `LLM_ARCH_NAMES` of `src/llama-arch.cpp` at the tags b11000, b11620, b11900, b12100 and b12327 (a name first listed at a
 * tag was added after the tag before it). A running build at or below that number cannot load a model of the name; a build above
 * it may, and nothing is claimed. A name older than b11000 is not listed.
 */
const ABSENT_UP_TO: ReadonlyMap<string, number> = new Map(
  Object.entries({
    11000: 'clef gemma-embedding2 glm5-next hrm_text k2-horizon vllm-decision2',
    11620: 'beam deepseek41 flint kolibri1 maion-coder muse-spark sensenova_u1',
    11900: 'clover_moe lfm3 limite metis16 mistral-large4',
    12100: 'kimi-k31 ricursive xing4_0',
  }).flatMap(([build, names]) => names.split(' ').map((name) => [name, Number(build)] as const)),
);

/**
 * Whether the engine can run a model of this `general.architecture`. A repo with no reading of its architecture counts as
 * runnable: the engine says no itself at the load, and nothing is hidden for a guess. A name the literal lacks runs only on a build
 * newer than the literal's (the engine may know it, and «Потрібне оновлення рушія» would be a false mark there); a name the
 * literal has that a running build older than the name's arrival cannot load does not run on that build.
 */
export function engineRuns(architecture: string | undefined, build?: number): boolean {
  if (architecture === undefined) {
    return true;
  }
  const name = architecture.toLowerCase();
  const absentUpTo = ABSENT_UP_TO.get(name);
  if (build !== undefined && absentUpTo !== undefined && build <= absentUpTo) {
    return false;
  }
  return ENGINE_ARCHITECTURES.has(name) || (build !== undefined && build > ARCHS_BUILD);
}

/**
 * Where llama.cpp's `llama-server` stands, for the engine's block of the settings: not supplied while the exe is missing; else
 * supplied, with the build it prints and `update` when that build is older than the one the app ships (`pinned`). A build that could not
 * be read, or an app that pins none, says no update: nothing is claimed of what is unknown.
 */
export function llamaEngineOf(
  present: boolean,
  build: number | undefined,
  pinned?: number,
): LlamaEngine {
  const shipped = pinned === undefined ? {} : { pinned };
  if (!present) {
    return { state: 'not-supplied', ...shipped };
  }
  return {
    state: 'supplied',
    ...(build === undefined ? {} : { build }),
    update: build !== undefined && pinned !== undefined && build < pinned,
    ...shipped,
  };
}

/** Architectures that only turn text into vectors (or rank it): the header's `pooling_type` says so too, where it is read. */
const EMBEDDING_ARCHITECTURES: ReadonlySet<string> = new Set([
  'bert',
  'modern-bert',
  'nomic-bert',
  'nomic-bert-moe',
  'neo-bert',
  'jina-bert-v2',
  'jina-bert-v3',
  'eurobert',
  't5encoder',
  'gemma-embedding',
  'gemma-embedding2',
  'llama-embed',
]);

/** Architectures that make sound, not text. */
const SPEECH_ARCHITECTURES: ReadonlySet<string> = new Set([
  'qwen3tts',
  'pockettts',
  'wavtokenizer-dec',
]);

/**
 * Why a model the engine loads still cannot be the assistant, or `undefined` for one that chats (and for an unread file:
 * nothing is judged by a guess). The header decides where it speaks (`<arch>.pooling_type` above 0 is an embedding or
 * ranking model); the architecture's name decides otherwise.
 */
export function notAssistantOf(
  facts: Pick<GgufFacts, 'architecture' | 'poolingType'> | undefined,
): NotAssistant | undefined {
  const architecture = facts?.architecture?.toLowerCase();
  if (architecture === undefined) {
    return undefined;
  }
  if (SPEECH_ARCHITECTURES.has(architecture)) {
    return 'speech';
  }
  return (facts?.poolingType ?? 0) > 0 || EMBEDDING_ARCHITECTURES.has(architecture)
    ? 'embedding'
    : undefined;
}
