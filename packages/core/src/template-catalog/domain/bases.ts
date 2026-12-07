/**
 * The base models of a template's family on Hugging Face: where the LoRA list of a built entry looks. The index names
 * a template's models by family («FLUX.2 Dev», «Anima»), never by repo, and the `base_model` tags on repacks are wrong, so the repo
 * is searched for by the family's name.
 */

/** One repo of a search answer. */
export interface SearchHit {
  readonly id: string;
  readonly downloads: number;
}

/** Owners whose repos repack a maker's model for ComfyUI or a quantised format: LoRAs name the maker's repo, never these. */
const REPACK_OWNERS = [
  'comfy-org',
  'unsloth',
  'city96',
  'silveroxides',
  'kijai',
  'calcuis',
  'gguf-org',
  'deepbeepmeep',
];

/** Words of a repo name that say it is a derived file set, not the model: a quantised copy, an adapter, a part of a pipeline. */
const DERIVED_WORDS = /gguf|fp8|nvfp4|int8|int4|awq|onnx|mlx|lora|controlnet|vae|lightning/;

/** A name as letters and digits only, lower case: «FLUX.2 Dev» and «FLUX.2-dev» are the same. */
const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The family names to look for, in the order the index gives them: those another name of the list begins with are dropped
 * («FLUX» and «FLUX.1» when «FLUX.1 Krea» is there), as the more specific name says what the more general one does.
 */
export function familiesOf(models: readonly string[] | undefined): string[] {
  const names = (models ?? []).map((name) => name.trim()).filter((name) => name !== '');
  return names.filter(
    (name) =>
      !names.some((other) => plain(other) !== plain(name) && plain(other).startsWith(plain(name))),
  );
}

/**
 * The repo a family stands for in a search answer: the most downloaded whose name is the family's, not a repack of another owner's
 * and not a derived file set; `undefined` when none is left, so a guess never becomes a base (a loose match lists the LoRAs of
 * another model).
 */
export function baseOf(family: string, hits: readonly SearchHit[]): string | undefined {
  const wanted = plain(family);
  const fits = hits.filter((hit) => {
    const [owner = '', name = ''] = hit.id.split('/');
    return (
      plain(name) === wanted &&
      !REPACK_OWNERS.includes(owner.toLowerCase()) &&
      !DERIVED_WORDS.test(name.toLowerCase())
    );
  });
  return fits.reduce<SearchHit | undefined>(
    (best, hit) => (best === undefined || hit.downloads > best.downloads ? hit : best),
    undefined,
  )?.id;
}
