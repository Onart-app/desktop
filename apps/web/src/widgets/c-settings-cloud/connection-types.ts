import { REMOTE_PROVIDER_FACTS, REMOTE_PROVIDER_IDS } from '@onart/contracts';

import type { RemoteProviderGroup, RemoteProviderId } from '@onart/contracts';

/** One row of the connection-type menu: what a pick reports, the type's name, its logo and the short fact at the row's end. */
export interface ConnectionTypeChoice<Id extends string = RemoteProviderId> {
  value: Id;
  label: string;
  mark: Id;
  meta: string;
}

/**
 * The rows of the connection-type menu, from the one table of types: the built services in the table's order, a separator, then the built
 * protocols; the separator stands only when both groups have a type. `name` and `fact` are the words of a type (its name and the fact at the row's
 * end; a connected type says so there). `ids` and `groups` default to the contract's table, a parameter only so a table with both groups can be tried.
 */
export function connectionTypeChoices<Id extends string = RemoteProviderId>(
  name: (id: Id) => string,
  fact: (id: Id) => string,
  ids: readonly Id[] = REMOTE_PROVIDER_IDS as unknown as readonly Id[],
  groups: Readonly<Record<Id, RemoteProviderGroup>> = Object.fromEntries(
    REMOTE_PROVIDER_IDS.map((id) => [id, REMOTE_PROVIDER_FACTS[id].group]),
  ) as Record<Id, RemoteProviderGroup>,
): (ConnectionTypeChoice<Id> | 'sep')[] {
  const rows = (group: RemoteProviderGroup): ConnectionTypeChoice<Id>[] =>
    ids
      .filter((id) => groups[id] === group)
      .map((id) => ({ value: id, label: name(id), mark: id, meta: fact(id) }));
  const services = rows('service');
  const protocols = rows('protocol');
  return services.length > 0 && protocols.length > 0
    ? [...services, 'sep', ...protocols]
    : [...services, ...protocols];
}
