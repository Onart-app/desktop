import { searchRows } from '../../shared/lib/index.ts';

/** The most model rows a connection's page lists before «Ще N»: the rest wait behind the press. */
const MODELS_SHOWN = 8;

/** One model row of a connection's page: the service's own id, and whether it is picked (it stands in the «Модель» menu). */
export interface ModelRow {
  name: string;
  picked: boolean;
}

/** What the models of a connection's page draw: the rows now shown, how many wait behind «Ще N», and whether the search stands above them. */
export interface ModelsView {
  rows: ModelRow[];
  hidden: number;
  search: boolean;
}

/**
 * The models of a connection's page as a pure function of what the service lists, what is picked and the search: the service's list in its
 * order, then each picked name the list lacks (a name typed by hand, or one the service dropped), so every pick can be taken back. The search
 * stands while more than {@link MODELS_SHOWN} rows exist and keeps the rows that hold every typed word; {@link MODELS_SHOWN} rows are drawn, the
 * rest counted in `hidden` until `expanded`.
 */
export function connectionModelsView(
  listed: readonly string[],
  picked: readonly string[],
  query: string,
  expanded: boolean,
): ModelsView {
  const chosen = new Set(picked);
  const names = [...new Set([...listed, ...picked])];
  const { search, keep } = searchRows(names.length, MODELS_SHOWN, query);
  const kept = names.filter(keep);
  const shown = expanded ? kept : kept.slice(0, MODELS_SHOWN);
  return {
    rows: shown.map((name) => ({ name, picked: chosen.has(name) })),
    hidden: kept.length - shown.length,
    search,
  };
}

/** The models of a connection after a pick is pressed: the name leaves when it was picked, else it joins at the end. */
export const togglePicked = (picked: readonly string[], name: string): string[] =>
  picked.includes(name) ? picked.filter((one) => one !== name) : [...picked, name];
