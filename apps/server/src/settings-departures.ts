import { isRecord } from '@onart/contracts';

/**
 * A flat section of `config.json` after a change, for a section whose file holds departures from the defaults only: the stored keys
 * the patch does not name stay, the keys it names take its value, and a key equal to its default is left out, so a section that
 * is back to its defaults is `undefined` and its key goes. The result is validated by the config's own schema afterwards.
 */
export const departuresFile = (
  stored: unknown,
  patch: object,
  defaults: Readonly<Record<string, unknown>>,
): Record<string, unknown> | undefined => {
  const named = Object.entries(patch).filter(([, value]) => value !== undefined);
  const merged = { ...(isRecord(stored) ? stored : {}), ...Object.fromEntries(named) };
  const section = Object.entries(merged).filter(([key, value]) => value !== defaults[key]);
  return section.length === 0 ? undefined : Object.fromEntries(section);
};
