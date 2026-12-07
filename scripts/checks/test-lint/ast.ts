/**
 * A small, loose view of the syntax tree for the test-lint rules: ESLint hands over ESTree nodes, TypeScript adds its own
 * (`as`, `satisfies`, `!`), and the rules only ask what a node is called, what it holds and what its chain of members reads.
 */

/** One node of the tree as the rules read it: its kind, its place, and whatever fields that kind holds. */
export interface Node {
  readonly type: string;
  readonly loc?: unknown;
  readonly parent?: Node | null;
  readonly [field: string]: unknown;
}

/** Whether `value` is a syntax node. */
export const isNode = (value: unknown): value is Node =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { readonly type?: unknown }).type === 'string';

/** The node held in `field` of `node`, if there is one. */
export const child = (node: Node, field: string): Node | undefined => {
  const value = node[field];
  return isNode(value) ? value : undefined;
};

/** The nodes held in the list `field` of `node` (a hole or a non-node is left out). */
export const children = (node: Node, field: string): readonly Node[] => {
  const value = node[field];
  return Array.isArray(value) ? value.filter(isNode) : [];
};

/** The wrappers that change nothing at run time: `x as T`, `x satisfies T`, `x!`, `(x)`, `x?.y`. */
const WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'ParenthesizedExpression',
  'ChainExpression',
  'AwaitExpression',
]);

/** `node` with the run-time-neutral wrappers taken off. */
export const unwrap = (node: Node | undefined): Node | undefined => {
  let current = node;
  while (current !== undefined && WRAPPERS.has(current.type)) {
    current = child(current, current.type === 'AwaitExpression' ? 'argument' : 'expression');
  }
  return current;
};

/** The name of an identifier node. */
export const identifier = (node: Node | undefined): string | undefined =>
  node?.type === 'Identifier' ? (node.name as string) : undefined;

/** The name a member expression reads (`a.b`, `a['b']`), when it is plain. */
export const memberName = (node: Node): string | undefined => {
  const property = child(node, 'property');
  if (node.computed === true) {
    return property?.type === 'Literal' && typeof property.value === 'string'
      ? property.value
      : undefined;
  }
  return identifier(property);
};

/** Every node below `root` (and `root` itself) handed to `visit`, parents first. */
export const walk = (root: Node, visit: (node: Node) => void): void => {
  visit(root);
  for (const [field, value] of Object.entries(root)) {
    if (field === 'parent' || field === 'loc' || field === 'range') continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (isNode(item)) walk(item, visit);
    }
  }
};

/** The chain a callee spells: its base node and the member names read from it, in order (`a.b.c` is base `a`, names `b`, `c`). */
export const chainOf = (callee: Node | undefined): { base?: Node; names: string[] } => {
  const names: string[] = [];
  let current = unwrap(callee);
  while (current?.type === 'MemberExpression') {
    const name = memberName(current);
    if (name === undefined) return { names: [] };
    names.unshift(name);
    current = unwrap(child(current, 'object'));
  }
  return current === undefined ? { names } : { base: current, names };
};
