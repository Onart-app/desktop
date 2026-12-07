/**
 * The test-lint rules: the kinds of test the tests' rules forbid, each found on the syntax tree of one
 * test file and held against the list of today's faults by `ratchet.ts`.
 */
import { chainOf, child, children, identifier, isNode, memberName, unwrap, walk } from './ast.ts';
import { ratcheted } from './ratchet.ts';

import type { Node } from './ast.ts';
import type { Rule, Scope } from 'eslint';

/**
 * What a test of the screen must not read: a class, a tag, markup, a snapshot. A call (`wrapper.classes()`, `.html()`), a plain
 * property (`el.innerHTML`) or a matcher (`toHaveClass`). The accessible state an attribute carries (`aria-*`, `role`, `data-*`) is
 * what a user's tool reads and stays allowed; only the attributes that are looks (`class`, `style`) are refused.
 */
const MARKUP_CALLS: ReadonlySet<string> = new Set(['classes', 'html']);
const ATTRIBUTE_CALLS: ReadonlySet<string> = new Set([
  'attributes',
  'getAttribute',
  'hasAttribute',
]);
const LOOK_ATTRIBUTES: ReadonlySet<string> = new Set(['class', 'style']);
const MARKUP_READS: ReadonlySet<string> = new Set([
  'innerHTML',
  'outerHTML',
  'className',
  'classList',
  'tagName',
  'nodeName',
  'toHaveClass',
  'toMatchSnapshot',
  'toMatchInlineSnapshot',
  'toMatchFileSnapshot',
]);

/** The largest table (`it.each`, `test.each`, `describe.each`) a test may hold: classes of branch, not rows of the product. */
const MAX_TABLE_ROWS = 8;

const CYRILLIC = /[Ѐ-ӿ]/;
const HELPER_ASSERTION = /^(expect[A-Z_$]|assert|audit|verify|check|judge|refuse|ensure)/;
const TEST_NAMES: ReadonlySet<string> = new Set(['it', 'test']);
const TABLE_OWNERS: ReadonlySet<string> = new Set(['it', 'test', 'describe']);
const TEST_MODIFIERS: ReadonlySet<string> = new Set(['only', 'concurrent', 'sequential', 'fails']);
const TABLE_MODIFIERS: ReadonlySet<string> = new Set([...TEST_MODIFIERS, 'skip']);
const CALL_FORMS: ReadonlySet<string> = new Set(['each', 'for', 'skipIf', 'runIf']);
const WEAK_MATCHERS: ReadonlySet<string> = new Set(['toBeDefined', 'toBeTruthy']);
const FUNCTIONS: ReadonlySet<string> = new Set(['ArrowFunctionExpression', 'FunctionExpression']);

/** The listener of one node kind, typed for the ESLint handler it becomes. */
const on =
  (handler: (node: Node) => void) =>
  (node: unknown): void => {
    handler(node as Node);
  };

/** Whether `callee` names Vitest's `expect` (or `expect.soft`, `expect.poll`, `expectTypeOf`): what starts an assertion. */
const startsAssertion = (callee: Node | undefined): boolean => {
  const { base, names } = chainOf(callee);
  const name = identifier(base);
  if (name === 'expectTypeOf' || name === 'assertType') return names.length === 0;
  if (name !== 'expect') return false;
  return names.length === 0 || (names.length === 1 && ['soft', 'poll'].includes(names[0] ?? ''));
};

/** The matcher a call applies to an `expect(...)` (`expect(x).not.toBe(y)`), if the call is one. */
const matcherOf = (call: Node): { matcher: string; negated: boolean } | undefined => {
  const { base, names } = chainOf(child(call, 'callee'));
  const matcher = names.at(-1);
  if (base?.type !== 'CallExpression' || matcher === undefined) return undefined;
  return startsAssertion(child(base, 'callee'))
    ? { matcher, negated: names.includes('not') }
    : undefined;
};

/** Whether the call is an assertion that proves something: a matcher on `expect(...)`, or a helper named for one. */
const isWeak = ({ matcher, negated }: { matcher: string; negated: boolean }): boolean =>
  negated ? matcher.startsWith('toThrow') : WEAK_MATCHERS.has(matcher);

/** The callee's last name (`assertEqual`, `h.expectOk`). */
const calleeName = (call: Node): string | undefined => {
  const callee = unwrap(child(call, 'callee'));
  return callee?.type === 'MemberExpression' ? memberName(callee) : identifier(callee);
};

/** How strongly a test body asserts: nothing, only the weak matchers, or something (a call of a helper of this file that asserts counts). */
const assertionStrength = (
  body: Node,
  asserting: ReadonlySet<string>,
): 'none' | 'weak' | 'strong' => {
  const found = { seen: false, strong: false };
  walk(body, (node) => {
    if (node.type !== 'CallExpression') return;
    const matcher = matcherOf(node);
    if (matcher !== undefined) {
      found.seen = true;
      found.strong ||= !isWeak(matcher);
      return;
    }
    const name = calleeName(node) ?? '';
    if (HELPER_ASSERTION.test(name) || asserting.has(name)) found.strong = found.seen = true;
  });
  if (!found.seen) return 'none';
  return found.strong ? 'strong' : 'weak';
};

/** The functions this file defines by name (`function f() {}`, `const f = () => {}`): name → bodies. */
const definedFunction = (node: Node): [string, Node] | undefined => {
  const declared = node.type === 'FunctionDeclaration' ? identifier(child(node, 'id')) : undefined;
  if (declared !== undefined) return [declared, node];
  const init = unwrap(child(node, 'init'));
  const name = node.type === 'VariableDeclarator' ? identifier(child(node, 'id')) : undefined;
  return name !== undefined && init !== undefined && FUNCTIONS.has(init.type)
    ? [name, init]
    : undefined;
};

/** The names of the functions defined in a file that assert, directly or through another that does. */
const assertingFunctions = (defined: ReadonlyMap<string, Node[]>): Set<string> => {
  const asserting = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, bodies] of defined) {
      if (
        asserting.has(name) ||
        !bodies.some((body) => assertionStrength(body, asserting) === 'strong')
      )
        continue;
      asserting.add(name);
      grew = true;
    }
  }
  return asserting;
};

/** The function of a call that declares a test which runs (`it('x', fn)`, `it.each(rows)('x', fn)`), if the call is one. */
const testBody = (call: Node): Node | undefined => {
  const callee = unwrap(child(call, 'callee'));
  let chain = chainOf(callee);
  if (callee?.type === 'CallExpression') {
    const inner = chainOf(child(callee, 'callee'));
    if (!CALL_FORMS.has(inner.names.at(-1) ?? '')) return undefined;
    chain = { ...inner, names: inner.names.slice(0, -1) };
  }
  if (!TEST_NAMES.has(identifier(chain.base) ?? '')) return undefined;
  if (!chain.names.every((name) => TEST_MODIFIERS.has(name))) return undefined;
  return children(call, 'arguments').find((argument) => FUNCTIONS.has(argument.type));
};

/** The rows of the table a `.each` call is given, when they can be counted where it stands; `undefined` for a computed table. */
const tableRows = (
  call: Node,
  resolve: (name: string, from: Node) => Node | undefined,
): number | undefined => {
  const chain = chainOf(child(call, 'callee'));
  const form = chain.names.at(-1);
  const owner = identifier(chain.base);
  if (owner === undefined || !TABLE_OWNERS.has(owner) || (form !== 'each' && form !== 'for')) {
    return undefined;
  }
  if (!chain.names.slice(0, -1).every((name) => TABLE_MODIFIERS.has(name))) return undefined;
  let table = unwrap(children(call, 'arguments')[0]);
  const name = identifier(table);
  if (name !== undefined) table = unwrap(resolve(name, call));
  if (table?.type !== 'ArrayExpression') return undefined;
  const rows = [...(Array.isArray(table.elements) ? (table.elements as unknown[]) : [])];
  return rows.some((row) => isNode(row) && row.type === 'SpreadElement') ? undefined : rows.length;
};

/** The initialiser of the variable `name` as seen from `from`, when it is declared with one in this file. */
const initialiserOf = (context: Rule.RuleContext, name: string, from: Node): Node | undefined => {
  let scope: Scope.Scope | null = context.sourceCode.getScope(from as unknown as Rule.Node);
  while (scope !== null) {
    const definition: unknown = scope.set.get(name)?.defs[0]?.node;
    if (isNode(definition)) return child(definition, 'init');
    scope = scope.upper;
  }
  return undefined;
};

/** Whether the member read `node` (named `name`) reads a class, a tag, an attribute that is a look, markup or a snapshot. */
const readsMarkup = (node: Node, name: string): boolean => {
  if (MARKUP_READS.has(name)) return true;
  const call =
    node.parent?.type === 'CallExpression' && node.parent.callee === node ? node.parent : undefined;
  if (call === undefined) return false;
  const first = children(call, 'arguments')[0];
  const look = first?.type === 'Literal' && LOOK_ATTRIBUTES.has(String(first.value));
  return MARKUP_CALLS.has(name) || (look && ATTRIBUTE_CALLS.has(name));
};

/** Whether `node` sits inside an assertion: the arguments of `expect(...)` or of a matcher on it. */
const insideAssertion = (node: Node): boolean => {
  for (let up = node.parent; up !== undefined && up !== null; up = up.parent) {
    if (up.type !== 'CallExpression') continue;
    if (startsAssertion(child(up, 'callee')) || matcherOf(up) !== undefined) return true;
  }
  return false;
};

/**
 * Whether `source` names a module of the product: ours (a relative path, an `@onart` package), not a test. A test world under
 * `testing/` is the product's way in for a test elsewhere, but the subject of a test that sits in `testing/` itself (a fake's
 * own test), which then reaches the product only through a module outside `testing/`.
 */
const isProductModule = (source: string, fromSupport: boolean): boolean => {
  const ours = source.startsWith('.') || source.startsWith('@onart/');
  const support = /(^|\/)testing(\/|\.|$)/.test(source) && fromSupport;
  return ours && !support && !source.endsWith('.test.ts') && !source.startsWith('@onart/test-kit');
};

/** The text of a string-like node: a literal's value or pattern, a template piece's cooked text. */
const textOf = (node: Node): string => {
  if (node.type === 'TemplateElement') {
    const value = node.value as { cooked?: string | null; raw: string };
    return value.cooked ?? value.raw;
  }
  const regex = node.regex as { pattern: string } | undefined;
  return regex?.pattern ?? (typeof node.value === 'string' ? node.value : '');
};

/** The module a mock names: a string, or `import('...')`, when it is a plain text. */
const mockedModule = (call: Node): string | undefined => {
  const argument = children(call, 'arguments')[0];
  const source = argument?.type === 'ImportExpression' ? child(argument, 'source') : argument;
  return source?.type === 'Literal' && typeof source.value === 'string' ? source.value : undefined;
};

/** The rules by name. */
export const RULES: Readonly<Record<string, Rule.RuleModule>> = {
  'no-ui-markup': ratcheted('no-ui-markup', {
    description:
      'a test of the SPA or the shell asserts on a class, a tag, an attribute, markup or a snapshot of the screen',
    what: 'A test does not assert on a class, a tag, an attribute, markup or a snapshot of the screen: assert what the user gets (a text of the words table, a state, an effect); looks are a shot.',
    listeners: (_context, fault) => ({
      MemberExpression: on((node) => {
        const name = memberName(node);
        if (name === undefined) return;
        if (readsMarkup(node, name)) fault(node);
      }),
    }),
  }),

  'no-cyrillic-assertion': ratcheted('no-cyrillic-assertion', {
    description: 'a test asserts on a Cyrillic literal outside the words package',
    what: 'A test does not assert on Ukrainian wording: take the text from the words table, or use Latin data.',
    listeners: (_context, fault) => {
      const check = on((node) => {
        if (CYRILLIC.test(textOf(node)) && insideAssertion(node)) fault(node);
      });
      return { Literal: check, TemplateElement: check };
    },
  }),

  'no-mock-of-product': ratcheted('no-mock-of-product', {
    description: 'a test mocks a module of the product',
    what: 'A test does not mock a module of ours (a relative path, an @onart package): give the code a port and a fake.',
    listeners: (_context, fault) => ({
      CallExpression: on((node) => {
        const { base, names } = chainOf(child(node, 'callee'));
        if (identifier(base) !== 'vi' || names.length !== 1) return;
        if (names[0] !== 'mock' && names[0] !== 'doMock') return;
        const source = mockedModule(node);
        if (source !== undefined && (source.startsWith('.') || source.startsWith('@onart/')))
          fault(node);
      }),
    }),
  }),

  'no-empty-test': ratcheted('no-empty-test', {
    description: 'a test has no assertion, or only toBeDefined, toBeTruthy and not.toThrow',
    what: 'A test asserts something that can fail: a test with no assertion, or only toBeDefined, toBeTruthy and not.toThrow, proves nothing.',
    listeners: (_context, fault) => {
      const tests: [Node, Node][] = [];
      const defined = new Map<string, Node[]>();
      const define = on((node) => {
        const found = definedFunction(node);
        if (found !== undefined)
          defined.set(found[0], [...(defined.get(found[0]) ?? []), found[1]]);
      });
      return {
        FunctionDeclaration: define,
        VariableDeclarator: define,
        CallExpression: on((node) => {
          const body = testBody(node);
          if (body !== undefined) tests.push([node, body]);
        }),
        'Program:exit': on(() => {
          const asserting = assertingFunctions(defined);
          for (const [call, body] of tests) {
            if (assertionStrength(body, asserting) !== 'strong') fault(call);
          }
        }),
      };
    },
  }),

  'no-big-table': ratcheted('no-big-table', {
    description: `an it.each, test.each or describe.each table holds more than ${String(MAX_TABLE_ROWS)} rows`,
    what: `A table of cases holds classes of branch, ${String(MAX_TABLE_ROWS)} rows at most: a table of the product (commands, keys, codes) gets one test that walks it.`,
    listeners: (context, fault) => ({
      CallExpression: on((node) => {
        const rows = tableRows(node, (name, from) => initialiserOf(context, name, from));
        if (rows !== undefined && rows > MAX_TABLE_ROWS) fault(node);
      }),
    }),
  }),

  'imports-product': ratcheted('imports-product', {
    description: 'a test file imports no module of the product',
    what: 'A test file imports the product code it proves: this one imports none of ours.',
    listeners: (context, fault) => {
      let imported = false;
      const fromSupport = /[\\/]testing[\\/]/.test(context.filename);
      const note = on((node) => {
        const source = child(node, 'source');
        if (source?.type === 'Literal' && isProductModule(String(source.value), fromSupport))
          imported = true;
      });
      return {
        ImportDeclaration: note,
        ImportExpression: note,
        'Program:exit': on((node) => {
          if (!imported) fault(node);
        }),
      };
    },
  }),
};
