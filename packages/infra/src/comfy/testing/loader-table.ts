import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loaderTableOf } from '@onart/contracts';

import type { ObjectInfoFixture } from '@onart/contracts';

const specsOf = (name: string): Pick<ObjectInfoFixture, 'specs'> =>
  JSON.parse(readFileSync(join(import.meta.dirname, '..', 'fixtures', name), 'utf8')) as Pick<
    ObjectInfoFixture,
    'specs'
  >;

/**
 * The loaders of a few classes of the pinned node list (`fixtures/loader-specs.json`: their specs as `/object_info` gave them,
 * cut to what the table reads), for tests of the held graph. Every class a graph under test names as a loader is in it.
 */
export const TEST_LOADERS = loaderTableOf(specsOf('loader-specs.json'));

/** `TEST_LOADERS` and the five GGUF twins of the node pack (`fixtures/loader-specs-gguf.json`), the table of an engine that has it. */
export const GGUF_LOADERS = loaderTableOf({
  specs: { ...specsOf('loader-specs.json').specs, ...specsOf('loader-specs-gguf.json').specs },
});
