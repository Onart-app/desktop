/**
 * A table of words that follows the window's language: an object whose properties read `read()` each time they are asked, so a table kept in
 * a constant (`MEMORY_WORDS[id]`) says the current language's word when it is used inside a view, a `computed` or a template. `read` is
 * a function of the translation tree (`() => w().web.shared.lib.catalogQuery.memory`); its keys are the same in every language.
 */
export function liveWords<T extends Readonly<Record<string, string>>>(read: () => T): T {
  const table: Record<string, string> = {};
  for (const key of Object.keys(read())) {
    Object.defineProperty(table, key, { enumerable: true, get: () => read()[key] });
  }
  return table as T;
}
