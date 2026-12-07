/**
 * `Promise.allSettled` over `items` with at most `limit` calls of `run` in flight: a worker takes the next item when its own call
 * settles, so a long list (up to 500 frames) never opens that many requests at once. The results keep the items' order.
 */
export async function allSettledBounded<Item, Result>(
  items: readonly Item[],
  limit: number,
  run: (item: Item) => Promise<Result>,
): Promise<PromiseSettledResult<Result>[]> {
  const results = new Array<PromiseSettledResult<Result>>(items.length);
  let next = 0;
  async function work(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = items[index] as Item;
      try {
        results[index] = { status: 'fulfilled', value: await run(item) };
      } catch (reason: unknown) {
        results[index] = { status: 'rejected', reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, work));
  return results;
}
