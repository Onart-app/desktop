import type { Facet, HubRepo } from '@onart/contracts';

/** The counts the fake answers by default: the authors of the repos and the three 18+ options (the fake counts no other field). */
export function facetsOf(items: readonly HubRepo[]): Facet[] {
  const authors = [...new Set(items.map((item) => item.author))];
  const adult = [
    ['hide', items.filter((item) => !item.nsfw).length],
    ['show', items.length],
    ['only', items.filter((item) => item.nsfw).length],
  ] as const;
  return [
    {
      field: 'adult',
      kind: 'single',
      values: adult.map(([value, count]) => ({ value, count })),
      more: 0,
    },
    {
      field: 'author',
      kind: 'multi',
      values: authors.map((value) => ({
        value,
        count: items.filter((item) => item.author === value).length,
      })),
      more: 0,
    },
  ];
}
