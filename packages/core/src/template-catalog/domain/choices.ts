/** The converter's rule for a combo value the engine does not list. */
import { comboChoices, specDefault } from '@onart/contracts';

import { warn } from './convert-context.ts';

import type { Context, Link, NodeAt } from './convert-context.ts';
import type { InputSpec, Value } from './widgets.ts';

/**
 * A combo value the engine does not list takes the spec's default, with a warning. A combo with no listed choice is a file input
 * (the node list is captured on empty folders) and one with no default is left as it is: the graph check says whether the engine
 * runs it.
 */
export function listedChoice(
  ctx: Context,
  input: { name: string; spec: InputSpec; value: Value | Link },
  at: NodeAt,
): Value | Link {
  const { name, spec, value } = input;
  const choices = comboChoices(spec);
  const fallback = specDefault(spec);
  if (
    choices === undefined ||
    choices.length === 0 ||
    Array.isArray(value) ||
    choices.includes(value) ||
    fallback === undefined
  ) {
    return value;
  }
  warn(
    ctx,
    `${name} is ${JSON.stringify(value)}, which the engine does not list: it takes ${JSON.stringify(fallback)}`,
    at,
  );
  return fallback;
}
