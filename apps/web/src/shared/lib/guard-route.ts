/** The name of the guard route: the page another device meets until it has entered the password. */
export const GUARD_ROUTE = 'guard';

/** The guard route's path. */
export const GUARD_PATH = '/guard';

/**
 * Where the guard page goes after the right password: the `to` query it was sent with (the page the person was heading
 * for), or the studio's front page. Only a path inside the app counts — it starts with one `/` and is not the guard
 * itself — so the query cannot send anyone to another site.
 */
export function guardTarget(to: unknown): string {
  const raw: unknown = Array.isArray(to) ? (to as unknown[])[0] : to;
  if (typeof raw !== 'string' || !/^\/(?![/\\])/.test(raw)) {
    return '/';
  }
  return raw === GUARD_PATH || raw.startsWith(`${GUARD_PATH}?`) ? '/' : raw;
}

/** The location of the guard route that remembers `from`, the page to come back to. */
export function guardLocation(from: string): { name: string; query: { to: string } } {
  return { name: GUARD_ROUTE, query: { to: guardTarget(from) } };
}
