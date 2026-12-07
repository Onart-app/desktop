import { engineSamplingOf } from '@onart/contracts';

import type { TemplateCatalogInputs } from './template-catalog.ts';
import type { EngineSampling } from '@onart/contracts';
import type { EngineNodeList } from '@onart/infra';
import type { Logger } from 'pino';

/**
 * Which node list the store's rows were built on, against the one the engine has now: a list that moved makes a refresh due at
 * once, not at the hour. A store that never named its list is not due by it (the next refresh names it).
 */
export function watchNodeList(
  nodeList: TemplateCatalogInputs['nodeList'],
  log: Pick<Logger, 'warn'>,
) {
  let builtOn: string | undefined;
  let triedOn: string | undefined; // the last list a refresh ran on: a failed one waits its ten minutes
  let sampling: EngineSampling | undefined; // the names of the last list read, kept as one object while they are the same
  const read = async (): Promise<EngineNodeList | undefined> => {
    const list = await (nodeList?.() ?? Promise.resolve(undefined)).catch((error: unknown) => {
      log.warn({ err: error }, 'the engine node list was not read');
      return undefined;
    });
    const names = list === undefined ? undefined : engineSamplingOf(list.info);
    if (list !== undefined && JSON.stringify(names) !== JSON.stringify(sampling)) {
      sampling = names;
    }
    return list;
  };
  return {
    read,
    sampling: (): EngineSampling | undefined => sampling,
    built: (id: string | undefined): void => {
      builtOn = id;
    },
    /** Reads the list a refresh is about to run on and remembers it as tried. */
    begin: async (): Promise<EngineNodeList | undefined> => {
      const list = await read();
      triedOn = list?.id;
      return list;
    },
    moved: async (): Promise<boolean> => {
      const id = (await read())?.id;
      return id !== undefined && builtOn !== undefined && id !== builtOn && id !== triedOn;
    },
  };
}
