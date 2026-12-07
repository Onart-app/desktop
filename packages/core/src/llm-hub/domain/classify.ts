// Who made a GGUF model and which family it belongs to: the «Розробник» and «Сімейство» fields of the «LLM» catalog.
// Pure tables over what the list and the header give; a name the tables do not know is shown as it is written.

/** The word of a model whose maker is not known: a field value like any other, so the user can pick it. */
export const UNKNOWN_FACET = 'Unknown';

/** A model family: the architectures it covers (a lower-case prefix of `general.architecture`) and who makes it. */
interface FamilyRule {
  readonly family: string;
  readonly maker: string;
  readonly prefixes: readonly string[];
}

/** The families the catalog names, by architecture prefix; the first match wins. */
const FAMILIES: readonly FamilyRule[] = [
  { family: 'Qwen', maker: 'Qwen', prefixes: ['qwen'] },
  { family: 'Gemma', maker: 'Google', prefixes: ['gemma'] },
  { family: 'Mistral', maker: 'Mistral AI', prefixes: ['mistral', 'ministral'] },
  { family: 'Phi', maker: 'Microsoft', prefixes: ['phi'] },
  { family: 'GLM', maker: 'Z.ai', prefixes: ['glm', 'chatglm'] },
  { family: 'DeepSeek', maker: 'DeepSeek', prefixes: ['deepseek'] },
  { family: 'gpt-oss', maker: 'OpenAI', prefixes: ['gpt-oss'] },
  { family: 'Granite', maker: 'IBM', prefixes: ['granite'] },
  { family: 'LFM', maker: 'Liquid AI', prefixes: ['lfm'] },
  { family: 'Nemotron', maker: 'NVIDIA', prefixes: ['nemotron'] },
  { family: 'Llama', maker: 'Meta', prefixes: ['llama'] },
];

/** The makers' Hugging Face owners (lower case) as the catalog writes them, so `google` and `Google` are one value. */
const OWNER_MAKERS: Readonly<Record<string, string>> = {
  qwen: 'Qwen',
  google: 'Google',
  'meta-llama': 'Meta',
  meta: 'Meta',
  mistralai: 'Mistral AI',
  microsoft: 'Microsoft',
  'zai-org': 'Z.ai',
  thudm: 'Z.ai',
  'deepseek-ai': 'DeepSeek',
  openai: 'OpenAI',
  'ibm-granite': 'IBM',
  liquidai: 'Liquid AI',
  nvidia: 'NVIDIA',
};

/** The part of a repo id before `/`. */
const ownerOf = (repo: string): string => repo.split('/')[0] ?? repo;

/** The id of a model that names its base as `<owner>/<name>`, or `undefined`. */
const baseId = (baseModel: string | undefined): string | undefined =>
  baseModel?.includes('/') === true ? baseModel : undefined;

/** The family rule of an architecture, or `undefined` for one the table does not cover. */
function ruleOf(architecture: string | undefined): FamilyRule | undefined {
  const arch = architecture?.toLowerCase();
  return arch === undefined
    ? undefined
    : FAMILIES.find((rule) => rule.prefixes.some((prefix) => arch.startsWith(prefix)));
}

/** What the classification reads of a repo. */
export interface ClassifyInput {
  /** The repo's id, `<owner>/<name>`. */
  readonly repo: string;
  /** `cardData.base_model`, the model the repo quantises. */
  readonly baseModel?: string | undefined;
  /** The GGUF architecture (`qwen3`, `gemma3`, `llama`). */
  readonly architecture?: string | undefined;
}

/**
 * The model's maker: the owner of the model it quantises (`cardData.base_model`), else the maker of its family, else {@link UNKNOWN_FACET}.
 * An owner the table knows is written as the catalog spells the maker (`google` becomes `Google`), else as it is.
 */
export function makerOf({ baseModel, architecture }: ClassifyInput): string {
  const base = baseId(baseModel);
  if (base !== undefined) {
    const owner = ownerOf(base);
    return OWNER_MAKERS[owner.toLowerCase()] ?? owner;
  }
  return ruleOf(architecture)?.maker ?? UNKNOWN_FACET;
}

/**
 * The model's family from its architecture (`qwen3moe` becomes `Qwen`); `llama`, which many makers' models share, is refined by the owner of the
 * base model or, without one, of the repo (`mistralai/…` becomes `Mistral`). An architecture the table does not know is its own family as
 * written; `undefined` without an architecture (the header or the list has not said yet).
 */
export function familyOf({ repo, baseModel, architecture }: ClassifyInput): string | undefined {
  const rule = ruleOf(architecture);
  if (rule === undefined) {
    return architecture;
  }
  if (rule.family !== 'Llama') {
    return rule.family;
  }
  const owner = ownerOf(baseId(baseModel) ?? repo).toLowerCase();
  const maker = OWNER_MAKERS[owner];
  return FAMILIES.find((one) => one.maker === maker)?.family ?? rule.family;
}
