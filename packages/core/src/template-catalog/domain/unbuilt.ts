import { refusedNodeReason } from '@onart/contracts';

import { reasonOf } from './cause.ts';

import type { ComfyGraph } from '@onart/contracts';
import type { BindRefusal } from './bind-read.ts';
import type { Reason } from './cause.ts';
import type { Refusal } from './convert-context.ts';
import type { FileRefusal } from './files.ts';

// The reason a template is not a model yet: a refusal is a shape to teach the converter, never a verdict on the
// model. Each is built as a code and its text together (`cause.ts`).

/** The reason of a template whose shape the converter has not learned, or whose build broke. */
export const shapeReason = (node?: string): Reason => reasonOf('shape', { node });

/**
 * The reason for a conversion that was refused: an unknown class means a newer engine, anything else a shape to teach.
 */
export function conversionReason(refusals: readonly Refusal[]): Reason {
  const missing = refusals.find((one) => one.code === 'unknown-class');
  return missing === undefined
    ? shapeReason(refusals[0]?.class)
    : reasonOf('engine-update', { node: missing.class });
}

/** The reason for a binding that was refused. */
export function bindingReason(refusals: readonly BindRefusal[]): Reason {
  switch (refusals[0]?.code) {
    case 'no-sampler':
      return reasonOf('no-sampler');
    case 'two-samplers':
      return reasonOf('two-samplers');
    case 'no-encoder':
      return reasonOf('no-text');
    default:
      return shapeReason(refusals[0]?.class);
  }
}

/**
 * The reason for a graph the engine cannot run as it is: the class of the first node the studio refuses (a loader it does not hold),
 * else the engine's node list disagrees with the template (a value, an input or a link it does not know), which a newer engine fixes.
 */
export function graphReason(graph: ComfyGraph): Reason {
  const refused = Object.values(graph).find(
    (node) => refusedNodeReason(node.class_type) !== undefined,
  );
  return refused === undefined ? reasonOf('engine-update') : shapeReason(refused.class_type);
}

/** The reason for a file that cannot be planned. */
export const fileReason = (error: FileRefusal): Reason => reasonOf(error.code);
