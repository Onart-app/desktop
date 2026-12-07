/**
 * Splits a phrase at commas into trimmed, distinct, non-empty trigger words. Pure, and here
 * because both `core/loras` (the catalog) and `core/lora-hub` (the card and README sources) need it
 * and core modules may not import each other's domain.
 */
export function splitTriggerWords(text: string): string[] {
  return [
    ...new Set(
      text
        .split(',')
        .map((word) => word.trim())
        .filter((word) => word !== ''),
    ),
  ];
}
