import { join } from 'node:path';

import {
  fetchTemplateThumb,
  makeFileHeaderReader,
  makeFamilySearch,
  makeEntryStore,
  makeRepoLookup,
  makeTemplateIndexSource,
} from '@onart/infra';

import { engineNodeList } from './engine-node-list.ts';

import type { StudioConfig } from './config.ts';
import type { TemplateDoor } from './template-catalog.ts';

/**
 * The real outside of the catalog of templates: PyPI for the templates index (its wheels cached under `<data>/cache/templates`, the
 * last two kept), Hugging Face for the files, the built entries under `<data>/catalog/templates` (they are not a cache: a frame keeps
 * the graph it was made with), the index's CDN for the pictures and the engine's whole node list (the home's own, else the app's; read at a refresh and to see whether the list moved). A process
 * started with `--port` is a test, an agent's or a world's studio and gets the local parts only (the store and the node list), so it
 * lists the entries built in its own data folder and never reaches PyPI, Hugging Face or the index's CDN.
 */
export const productionTemplates = (config: StudioConfig): TemplateDoor => {
  const local = {
    store: makeEntryStore({ dir: join(config.dataDir, 'catalog', 'templates') }),
    fixture: engineNodeList,
  };
  return config.portPinned
    ? local
    : {
        ...local,
        source: makeTemplateIndexSource({
          fetch,
          dir: join(config.dataDir, 'cache', 'templates'),
        }),
        lookup: makeRepoLookup(),
        search: makeFamilySearch(),
        header: makeFileHeaderReader(),
        thumb: (name, signal) => fetchTemplateThumb(fetch, name, signal),
      };
};
