/**
 * The ESLint rule `no-template-arithmetic`: a component's template only shows what its script hands it. A figure (a percent, a
 * share, a sum, a count, a rounded number) is computed once, in a view function, an entity or a store, never in markup, where two
 * screens would round it twice. In a template expression (a text, a binding, a condition, a list, a handler) it refuses:
 *
 * - binary arithmetic (`+ - * / % **`) except a string join, where one side is a string or a template literal;
 * - any `Math.*`;
 * - a call of `.toFixed`, `.toLocaleString`, `.reduce`, `Number(…)`, `parseInt(…)` and `parseFloat(…)`.
 *
 * Comparisons, unary minus and `String(…)` stay allowed. There is no comment that switches it off: the way out is a function in
 * the script. Needs `vue-eslint-parser` (the Vue block of the SPA's config).
 */
import type { Rule } from 'eslint';

/** A node of the template's expression tree: only the parts this rule reads. */
interface Expr {
  type: string;
  operator?: string;
  left?: Expr;
  right?: Expr;
  object?: Expr;
  property?: Expr;
  callee?: Expr;
  computed?: boolean;
  name?: string;
  value?: unknown;
}

interface TemplateServices {
  defineTemplateBodyVisitor(
    template: Record<string, (node: never) => void>,
    script?: Record<string, (node: never) => void>,
  ): Rule.RuleListener;
}

const ARITHMETIC: ReadonlySet<string> = new Set(['+', '-', '*', '/', '%', '**']);
const NUMBER_CALLS: ReadonlySet<string> = new Set(['Number', 'parseInt', 'parseFloat']);
const NUMBER_METHODS: ReadonlySet<string> = new Set(['toFixed', 'toLocaleString', 'reduce']);

/** Whether `node` reads as text: a string, a template literal, or a join that has one of those in it. */
const isText = (node: Expr | undefined): boolean =>
  node !== undefined &&
  ((node.type === 'Literal' && typeof node.value === 'string') ||
    node.type === 'TemplateLiteral' ||
    (node.type === 'BinaryExpression' &&
      node.operator === '+' &&
      (isText(node.left) || isText(node.right))));

/** The name a member expression reads: `toFixed` of `x.toFixed` and of `x['toFixed']`. */
const memberName = (node: Expr): string | undefined => {
  const property = node.property;
  if (property === undefined) {
    return undefined;
  }
  if (node.computed !== true) {
    return property.name;
  }
  return typeof property.value === 'string' ? property.value : undefined;
};

const noTemplateArithmetic: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      arithmetic:
        'A template does no arithmetic ({{ what }}): compute the figure in a view function, an entity or a store, and show it as given.',
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices as Partial<TemplateServices> | undefined;
    if (services?.defineTemplateBodyVisitor === undefined) {
      return {};
    }
    const report = (node: Expr, what: string): void => {
      context.report({ node, messageId: 'arithmetic', data: { what } });
    };
    return services.defineTemplateBodyVisitor({
      BinaryExpression(node: Expr) {
        if (node.operator !== undefined && ARITHMETIC.has(node.operator)) {
          if (node.operator === '+' && (isText(node.left) || isText(node.right))) {
            return;
          }
          report(node, `\`${node.operator}\``);
        }
      },
      MemberExpression(node: Expr) {
        if (node.object?.type === 'Identifier' && node.object.name === 'Math') {
          report(node, 'Math');
          return;
        }
        const name = memberName(node);
        if (name !== undefined && NUMBER_METHODS.has(name)) {
          report(node, `.${name}`);
        }
      },
      CallExpression(node: Expr) {
        const callee = node.callee;
        if (callee?.type === 'Identifier' && callee.name !== undefined) {
          if (NUMBER_CALLS.has(callee.name)) {
            report(node, `${callee.name}()`);
          }
        }
      },
    });
  },
};

/** The plugin the web config loads: one rule, named `no-template-arithmetic` under the plugin name `figures`. */
export const figuresPlugin = {
  meta: { name: 'onart-figures' },
  rules: { 'no-template-arithmetic': noTemplateArithmetic },
};
