import { isRemoteProviderId } from '@onart/contracts';

import { priceMeta } from '../../../entities/cloud/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import {
  fileLabelsText,
  modelFilesMissingText,
  roleWord,
  searchRows,
} from '../../../shared/lib/index.ts';

import type { ModelInfo } from '@onart/contracts';
import type { MenuEntry, MenuItem } from '../../../shared/ui/index.ts';

/** The value of the «Модель» menu's last row, which leaves for the «Моделі зображень» catalog. */
export const FIND_MODEL_ROW = '__find-model';

/** Which models the «Модель» menu lists: all of them, this PC's, or those of the servers. */
export type ModelFilter = 'all' | 'pc' | 'servers';

/** The filter's choices in the order the well draws them. */
export const MODEL_FILTERS: readonly ModelFilter[] = ['all', 'pc', 'servers'];

/** The most model rows a menu lists without a search: a longer list gets the search field at its top. */
const MODEL_SEARCH_FROM = 12;

/** What a model row is made from. */
type ModelRow = Pick<ModelInfo, 'id' | 'name' | 'remote' | 'files'>;

/**
 * The row of a model of this PC: a model whose chosen set lacks a part stands grey and cannot be picked, its tooltip (on the phone the
 * row's second line) naming the missing part; any other model is a plain row.
 */
function pcEntry(model: ModelRow): MenuItem {
  const { files } = model;
  if (files === undefined || files.installed === 'complete') {
    return { value: model.id, label: model.name };
  }
  const parts = fileLabelsText((files.missing ?? []).map(roleWord));
  return {
    value: model.id,
    label: model.name,
    disabled: true,
    ...(parts === '' ? {} : { words: modelFilesMissingText(parts) }),
  };
}

/** What the «Модель» menu is asked to draw besides the models and the filter. */
export interface ModelMenuAsk {
  /**
   * The connection type chosen in «Хмарні моделі»: only its models are listed under «Сервери». Absent while the settings have not
   * arrived, which narrows nothing.
   */
  active?: string | undefined;
  /** The host of each connection of a protocol by its id: the models of a connection stand under its host, not under the protocol's name. */
  hosts?: Readonly<Record<string, string>>;
  /** The words typed in the search: each must occur in a row's name; it counts only while the search stands. */
  query?: string;
}

/** What the «Модель» menu draws: its rows, whether its head holds the filter well and whether it holds the search. */
export interface ModelMenu {
  entries: MenuEntry[];
  /** Both this PC's models and the servers' have a row, so the filter offers a choice. */
  filter: boolean;
  /** More than {@link MODEL_SEARCH_FROM} model rows are listed, so the search stands at the top. */
  search: boolean;
}

/**
 * The «Модель» menu as a pure function of the listed models, the filter and the ask: this PC's models, then (with both groups shown) the «Сервери»
 * head, the chosen provider's head (its logo, name and count) and its models, each with its logo; «Знайти модель» last. Only the active
 * provider's models are listed: the choice narrows this menu and nothing else. The filter shows, and applies, only while both groups
 * have a row: with one group the whole list is shown whatever was chosen before. The search stands while more than {@link MODEL_SEARCH_FROM}
 * rows are listed; a typed query then keeps the rows that hold every word, and says so when none does.
 */
export function modelMenu(
  models: readonly ModelRow[],
  filter: ModelFilter,
  ask: ModelMenuAsk = {},
): ModelMenu {
  const pc = models.filter((model) => model.remote === undefined);
  const servers = models.filter(
    (model) =>
      model.remote !== undefined && (ask.active === undefined || model.remote.type === ask.active),
  );
  const both = pc.length > 0 && servers.length > 0;
  const chosen = both ? filter : 'all';
  const listed = (chosen === 'servers' ? 0 : pc.length) + (chosen === 'pc' ? 0 : servers.length);
  const { search, keep } = searchRows(listed, MODEL_SEARCH_FROM, ask.query);
  const pcShown = chosen === 'servers' ? [] : pc.filter((row) => keep(row.name));
  const serversShown = chosen === 'pc' ? [] : servers.filter((row) => keep(row.name));
  return {
    filter: both,
    search,
    entries: [
      ...pcShown.map(pcEntry),
      ...(pcShown.length > 0 && serversShown.length > 0
        ? ['sep' as const, { head: w().web.widgets.cParamsPanel.modelFilter.servers }]
        : []),
      ...serverEntries(serversShown, ask.hosts),
      ...(search && pcShown.length + serversShown.length === 0
        ? [{ head: w().common.nothingFound, note: true }]
        : []),
      'sep' as const,
      { value: FIND_MODEL_ROW, label: w().common.findModel, icon: 'search' as const, action: true },
    ],
  };
}

/** The models of the servers grouped by the connection they run on, in the order the first of each stands. */
function groupsOf(models: readonly ModelRow[]): ModelRow[][] {
  const groups = new Map<string, ModelRow[]>();
  for (const model of models) {
    const key = model.remote?.provider ?? '';
    groups.set(key, [...(groups.get(key) ?? []), model]);
  }
  return [...groups.values()];
}

/**
 * Each connection's head (its logo, name and count) and the server models under it, each with its logo and what a frame of it costs. A named
 * service's head is its name; a connection of a protocol is named by its host (`hosts`).
 */
function serverEntries(
  models: readonly ModelRow[],
  hosts: Readonly<Record<string, string>> | undefined,
): MenuEntry[] {
  return groupsOf(models).flatMap((group) => {
    const remote = group[0]?.remote;
    const type = remote?.type;
    const head: MenuEntry[] =
      remote !== undefined && type !== undefined && isRemoteProviderId(type)
        ? [
            {
              head: hosts?.[remote.provider] ?? w().common.remoteProviders[type],
              provider: type,
              count: group.length,
            },
          ]
        : [];
    return [
      ...head,
      ...group.map((model) => {
        const price = priceMeta(model.remote?.price);
        return {
          value: model.id,
          label: model.name,
          // the logo stands for the connection's type; a type the studio no longer runs has none
          ...(model.remote === undefined || !isRemoteProviderId(model.remote.type)
            ? {}
            : { provider: model.remote.type }),
          // what a frame of it costs, as the provider bills it: «$0.025 за мегапіксель»
          ...(price === undefined ? {} : { meta: price }),
        };
      }),
    ];
  });
}
