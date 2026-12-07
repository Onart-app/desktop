/**
 * The `/object_info` fixture: the engine's answer cut down to the class list, the partner-API classes and the
 * specs of the classes the converter allows (or of every class), keeping the engine's own key order (the widget order is the input
 * order). The importer's `capture` and the install's `node-list` step both reduce the engine's answer here.
 */
import { specClasses } from '@onart/core';

import type { ObjectInfoFixture } from '@onart/contracts';

/** One class of `/object_info`, as far as the fixture keeps it. */
export interface RawClass {
  readonly input?: {
    readonly required?: Record<string, readonly [unknown, Record<string, unknown>?]>;
    readonly optional?: Record<string, readonly [unknown, Record<string, unknown>?]>;
  };
  readonly output?: readonly string[];
  readonly api_node?: boolean;
}

/** The engine's whole `/object_info` answer: class name → class. */
export type RawObjectInfo = Readonly<Record<string, RawClass>>;

/**
 * Cuts the engine's `/object_info` answer down to the fixture. Pure; throws when a class it keeps a spec for has no inputs or
 * outputs. `all` keeps the spec of every class (the full node list the catalog refreshes over); otherwise only the allow-listed ones.
 */
export function reduceObjectInfo(
  comfyui: string,
  objectInfo: RawObjectInfo,
  options: { readonly all?: boolean } = {},
): ObjectInfoFixture {
  const classes = Object.keys(objectInfo).sort();
  const apiNodes = classes.filter((cls) => objectInfo[cls]?.api_node === true);
  const specs: Record<string, ObjectInfoFixture['specs'][string]> = {};
  for (const cls of options.all === true ? classes : specClasses(classes)) {
    const raw = objectInfo[cls];
    if (raw?.input === undefined || raw.output === undefined) {
      throw new Error(`/object_info has no input or output for ${cls}`);
    }
    const { required, optional } = raw.input;
    specs[cls] = {
      input: {
        ...(required === undefined ? {} : { required }),
        ...(optional === undefined ? {} : { optional }),
      },
      output: raw.output,
    };
  }
  return { comfyui, classes, apiNodes, specs };
}
