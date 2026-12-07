/** The items of a comma list, trimmed, without empty ones. */
const itemsOf = (list: string): string[] =>
  list
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter((item) => item !== '');

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The item stands in the text as whole words, case aside. */
const shownIn = (text: string, item: string): boolean =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${escape(item)}($|[^\\p{L}\\p{N}])`, 'iu').test(text);

/**
 * The negative prompt as the model wrote it, less every item the model added that the positive
 * prompt shows word for word (a small model sometimes bans the very moon an edit asked for): the
 * rule «never list anything the picture shows», kept by code. An item the user's own negative held is
 * never dropped. The list is written back with ", ".
 */
export const guardNegative = (negative: string, positive: string, userNegative = ''): string => {
  const own = new Set(itemsOf(userNegative).map((item) => item.toLowerCase()));
  return itemsOf(negative)
    .filter((item) => own.has(item.toLowerCase()) || !shownIn(positive, item))
    .join(', ');
};
