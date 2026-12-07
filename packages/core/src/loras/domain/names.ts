/** The extension every catalog file has. */
const LORA_EXTENSION = '.safetensors';

/**
 * A typed LoRA name in the catalog's form: trimmed, `/` as `\` (the name ComfyUI's
 * `lora_name` takes on Windows).
 */
export const normalizeLoraName = (typed: string): string => typed.trim().replaceAll('/', '\\');

/**
 * Finds the catalog name a typed one means: the exact name, else the same name in any letter
 * case (Windows file names are case-insensitive), else with `.safetensors` added.
 * @returns the catalog's own spelling, or `undefined`.
 */
export function findLoraName(names: readonly string[], typed: string): string | undefined {
  const wanted = normalizeLoraName(typed);
  const lower = wanted.toLowerCase();
  return (
    names.find((name) => name === wanted) ??
    names.find((name) => name.toLowerCase() === lower) ??
    names.find((name) => name.toLowerCase() === `${lower}${LORA_EXTENSION}`)
  );
}
