/**
 * The arithmetic of the engine's `ComfyMathExpression`, so the converter can fold the node to its value. It reads
 * what the engine's `simpleeval` reads for numbers: Python's operators and precedence (`//` floors, `%` takes the divisor's sign,
 * bit operators work on integers) and the functions the node offers. Anything else answers `undefined` and the node stays in the
 * graph: the converter never guesses.
 */

/** The names an expression reads, by name. */
export type Names = ReadonlyMap<string, number>;

/** Rounds half to even, as Python's `round` does. */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff !== 0.5) {
    return Math.round(value);
  }
  return floor % 2 === 0 ? floor : floor + 1;
}

/** The functions of the node: each takes the call's arguments. */
const FUNCTIONS: Readonly<Record<string, (args: readonly number[]) => number>> = {
  min: (args) => Math.min(...args),
  max: (args) => Math.max(...args),
  abs: ([one = Number.NaN]) => Math.abs(one),
  round: ([one = Number.NaN]) => roundHalfEven(one),
  sqrt: ([one = Number.NaN]) => Math.sqrt(one),
  ceil: ([one = Number.NaN]) => Math.ceil(one),
  floor: ([one = Number.NaN]) => Math.floor(one),
  int: ([one = Number.NaN]) => Math.trunc(one),
  float: ([one = Number.NaN]) => one,
  pow: ([base = Number.NaN, power = Number.NaN]) => base ** power,
  sum: (args) => args.reduce((total, one) => total + one, 0),
};

type Binary = (left: number, right: number) => number;

/** Python refuses a negative shift count: the expression is left to the engine. */
function invalid(): never {
  throw new RangeError('negative shift count');
}

const bits =
  (op: (left: bigint, right: bigint) => bigint): Binary =>
  (left, right) =>
    Number.isInteger(left) && Number.isInteger(right)
      ? Number(op(BigInt(left), BigInt(right)))
      : Number.NaN;

/** The binary operators by precedence level, loosest first. */
const LEVELS: readonly Readonly<Record<string, Binary>>[] = [
  { '|': bits((a, b) => a | b) },
  { '^': bits((a, b) => a ^ b) },
  { '&': bits((a, b) => a & b) },
  {
    '<<': bits((a, b) => (b < 0n ? invalid() : a << b)),
    '>>': bits((a, b) => (b < 0n ? invalid() : a >> b)),
  },
  { '+': (a, b) => a + b, '-': (a, b) => a - b },
  {
    '*': (a, b) => a * b,
    '/': (a, b) => a / b,
    '//': (a, b) => Math.floor(a / b),
    '%': (a, b) => a - b * Math.floor(a / b),
  },
];

const TOKEN = /\s*(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|[A-Za-z_]\w*|\*\*|\/\/|<<|>>|[-+*/%&|^~(),])/y;

/** Thrown by the parser for anything beyond the arithmetic above. */
class Unsupported extends Error {}

function tokens(text: string): string[] {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const match = TOKEN.exec(text);
    if (match === null) {
      if (text.slice(TOKEN.lastIndex).trim() === '') {
        break;
      }
      throw new Unsupported();
    }
    out.push(match[1] ?? '');
  }
  return out;
}

/** The parser's place in the tokens, and the names it may read. */
interface Parser {
  readonly list: readonly string[];
  readonly names: Names;
  at: number;
}

const peek = (p: Parser): string | undefined => p.list[p.at];

function take(p: Parser): string {
  const one = p.list[p.at];
  p.at += 1;
  if (one === undefined) {
    throw new Unsupported();
  }
  return one;
}

function expect(p: Parser, one: string): void {
  if (take(p) !== one) {
    throw new Unsupported();
  }
}

function call(p: Parser, name: string): number {
  const fn = FUNCTIONS[name];
  const args: number[] = [];
  expect(p, '(');
  while (peek(p) !== ')') {
    args.push(level(p, 0));
    if (peek(p) === ',') {
      take(p);
    }
  }
  expect(p, ')');
  if (fn === undefined || args.length === 0) {
    throw new Unsupported();
  }
  return fn(args);
}

function primary(p: Parser): number {
  const one = take(p);
  if (one === '(') {
    const inner = level(p, 0);
    expect(p, ')');
    return inner;
  }
  if (/^[\d.]/.test(one)) {
    return Number(one);
  }
  if (peek(p) === '(') {
    return call(p, one);
  }
  const named = p.names.get(one);
  if (named === undefined) {
    throw new Unsupported();
  }
  return named;
}

function power(p: Parser): number {
  const base = primary(p);
  if (peek(p) !== '**') {
    return base;
  }
  take(p);
  return base ** unary(p);
}

function unary(p: Parser): number {
  const one = peek(p);
  if (one === '-' || one === '+' || one === '~') {
    take(p);
    const value = unary(p);
    return one === '-' ? -value : one === '+' ? value : -value - 1;
  }
  return power(p);
}

function level(p: Parser, index: number): number {
  const ops = LEVELS[index];
  if (ops === undefined) {
    return unary(p);
  }
  let left = level(p, index + 1);
  for (let op = peek(p); op !== undefined && op in ops; op = peek(p)) {
    take(p);
    const apply = ops[op];
    if (apply === undefined) {
      throw new Unsupported();
    }
    left = apply(left, level(p, index + 1));
  }
  return left;
}

/** Evaluates `text` over `names`, or `undefined` when it uses anything beyond the arithmetic above. */
export function evaluate(text: string, names: Names): number | undefined {
  try {
    const parser: Parser = { list: tokens(text), names, at: 0 };
    const value = level(parser, 0);
    return parser.at === parser.list.length && Number.isFinite(value) ? value : undefined;
  } catch {
    // `Unsupported`, an unreadable character, or a bit shift Python would refuse: the node stays in the graph.
    return undefined;
  }
}
