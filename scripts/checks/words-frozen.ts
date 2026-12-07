/**
 * Guard 2 of the words guard: the translation tree is read inside a function, never frozen at module scope. A call of a function
 * that reads `w()` or `f()` (directly, through the file's own functions, or across files by the exported name) and a spread or a
 * destructure of a table whose getters read them, outside a function body, read the tree once and never follow a switch of language.
 */
import ts from 'typescript';

import { lineOf, scriptsOf, sourceOf } from './words-source.ts';

import type { Offence } from './words-source.ts';

/**
 * The names that read the tree: the functions that call `w()` or `f()` (directly, or through one of the file's own functions, or
 * an imported one by its exported name) and the tables with a getter that does.
 */
export interface WordSymbols {
  readonly functions: ReadonlySet<string>;
  readonly tables: ReadonlySet<string>;
}

const NO_SYMBOLS: WordSymbols = { functions: new Set(), tables: new Set() };

/** What a piece of a file knows: the local names that read the tree, and which of them it exports. */
interface Facts {
  /** The local names whose call reads the tree: `w`, `f`, the imported and the own word functions. */
  readonly callable: Set<string>;
  /** The local names of tables with a getter that reads it. */
  readonly tables: Set<string>;
  readonly exportedFunctions: Set<string>;
  readonly exportedTables: Set<string>;
}

/** The names a file binds `w` and `f` to: what it imports from the SPA's `shared/i18n` (an alias counts). */
function i18nBindings(imports: readonly Import[]): Set<string> {
  return new Set(
    imports
      .filter(
        (one) =>
          /(^|\/)i18n(\/index\.ts)?$/.test(one.from) &&
          (one.imported === 'w' || one.imported === 'f'),
      )
      .map((one) => one.local),
  );
}

/** One named import of a piece. */
interface Import {
  readonly from: string;
  readonly imported: string;
  readonly local: string;
}

/** The named imports of a piece. */
function importsOf(sf: ts.SourceFile): Import[] {
  return sf.statements.flatMap((statement) => {
    const named = ts.isImportDeclaration(statement)
      ? statement.importClause?.namedBindings
      : undefined;
    if (!ts.isImportDeclaration(statement) || named === undefined || !ts.isNamedImports(named)) {
      return [];
    }
    const from = ts.isStringLiteral(statement.moduleSpecifier)
      ? statement.moduleSpecifier.text
      : '';
    return named.elements.map((element) => ({
      from,
      imported: (element.propertyName ?? element.name).text,
      local: element.name.text,
    }));
  });
}

const unwrap = (node: ts.Expression | undefined): ts.Expression | undefined => {
  let one = node;
  while (
    one !== undefined &&
    (ts.isSatisfiesExpression(one) || ts.isAsExpression(one) || ts.isParenthesizedExpression(one))
  ) {
    one = one.expression;
  }
  return one;
};

/** The array methods that call their callback at once: a closure handed to one runs while the function does (a `computed` callback does not). */
const ITERATORS = new Set([
  'map',
  'flatMap',
  'filter',
  'forEach',
  'reduce',
  'some',
  'every',
  'find',
  'findLast',
  'sort',
  'toSorted',
]);

/** Whether a closure is handed to an array iterator, so it runs where the function runs. */
const runsNow = (fn: ts.Node): boolean =>
  ts.isCallExpression(fn.parent) &&
  ts.isPropertyAccessExpression(fn.parent.expression) &&
  ITERATORS.has(fn.parent.expression.name.text) &&
  fn.parent.arguments.includes(fn as ts.Expression);

/** Whether a call of one of `callable` stands in `node`, closures that do not run at once left out. */
function callsIn(node: ts.Node, callable: ReadonlySet<string>): boolean {
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    callable.has(node.expression.text)
  ) {
    return true;
  }
  if (ts.isFunctionLike(node) && !runsNow(node)) {
    return false;
  }
  return ts.forEachChild(node, (child) => callsIn(child, callable) || undefined) ?? false;
}

/**
 * Whether a function's body reads one of `callable`. A curried function (`(a) => (b) => …`) only builds the inner one: calling it
 * reads nothing.
 */
const reads = (body: ts.Node, callable: ReadonlySet<string>): boolean =>
  !ts.isFunctionLike(body) && callsIn(body, callable);

/** The body of an arrow or function expression held by a variable declaration, by its name. */
function functionOfDeclaration(declaration: ts.VariableDeclaration): ts.Node | undefined {
  const init = unwrap(declaration.initializer);
  return init !== undefined && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
    ? init.body
    : undefined;
}

/** The top-level functions of a piece (a declaration, or a variable holding an arrow or a function expression), by name. */
function topFunctions(sf: ts.SourceFile): Map<string, ts.Node> {
  const found = new Map<string, ts.Node>();
  for (const statement of sf.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined && statement.body) {
      found.set(statement.name.text, statement.body);
    }
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      const body = functionOfDeclaration(declaration);
      if (ts.isIdentifier(declaration.name) && body !== undefined) {
        found.set(declaration.name.text, body);
      }
    }
  }
  return found;
}

/** The top-level tables of a piece (an object literal in a variable), by name, with their getters' bodies. */
function topTables(sf: ts.SourceFile): Map<string, ts.Node[]> {
  const found = new Map<string, ts.Node[]>();
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      const init = unwrap(declaration.initializer);
      if (
        ts.isIdentifier(declaration.name) &&
        init !== undefined &&
        ts.isObjectLiteralExpression(init)
      ) {
        const bodies = init.properties
          .filter(ts.isGetAccessor)
          .flatMap((one) => (one.body ? [one.body] : []));
        found.set(declaration.name.text, bodies);
      }
    }
  }
  return found;
}

/** The local names a piece exports, as `local → exported`: a declaration with `export`, or an `export { a as b }`. */
function exportedNames(sf: ts.SourceFile): Map<string, string> {
  const found = new Map<string, string>();
  for (const statement of sf.statements) {
    for (const name of declaredNames(statement)) {
      found.set(name, name);
    }
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier === undefined &&
      statement.exportClause !== undefined &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        found.set((element.propertyName ?? element.name).text, element.name.text);
      }
    }
  }
  return found;
}

/** The names a statement declares and exports with the `export` keyword. */
function declaredNames(statement: ts.Statement): string[] {
  if (
    !ts.canHaveModifiers(statement) ||
    !ts.getModifiers(statement)?.some((one) => one.kind === ts.SyntaxKind.ExportKeyword)
  ) {
    return [];
  }
  if (ts.isFunctionDeclaration(statement)) {
    return statement.name === undefined ? [] : [statement.name.text];
  }
  return ts.isVariableStatement(statement)
    ? statement.declarationList.declarations.flatMap((one) =>
        ts.isIdentifier(one.name) ? [one.name.text] : [],
      )
    : [];
}

/** Adds the own functions and tables that read the tree, until no more are found (one can read it through another). */
function settle(sf: ts.SourceFile, callable: Set<string>, tables: Set<string>): void {
  const functions = topFunctions(sf);
  const own = topTables(sf);
  for (let grew = true; grew;) {
    const before = callable.size + tables.size;
    for (const [name, body] of functions) {
      if (reads(body, callable)) {
        callable.add(name);
      }
    }
    for (const [name, getters] of own) {
      if (getters.some((body) => reads(body, callable))) {
        tables.add(name);
      }
    }
    grew = callable.size + tables.size > before;
  }
}

/** What a piece reads the tree through, given the symbols the other files export (matched by the imported name). */
function analyse(sf: ts.SourceFile, symbols: WordSymbols): Facts {
  const imports = importsOf(sf);
  const callable = i18nBindings(imports);
  const tables = new Set<string>();
  for (const one of imports) {
    if (symbols.functions.has(one.imported)) {
      callable.add(one.local);
    }
    if (symbols.tables.has(one.imported)) {
      tables.add(one.local);
    }
  }
  settle(sf, callable, tables);
  const exported = exportedNames(sf);
  const named = (names: ReadonlySet<string>): Set<string> =>
    new Set([...exported].filter(([local]) => names.has(local)).map(([, name]) => name));
  const functions = topFunctions(sf);
  const own = topTables(sf);
  return {
    callable,
    tables,
    exportedFunctions: named(new Set([...callable].filter((name) => functions.has(name)))),
    exportedTables: named(new Set([...tables].filter((name) => own.has(name)))),
  };
}

/** The name an identifier expression holds, if it is one that `names` has. */
const nameIn = (node: ts.Node | undefined, names: ReadonlySet<string>): string | undefined =>
  node !== undefined && ts.isIdentifier(node) && names.has(node.text) ? node.text : undefined;

/** What a node outside a function body reads frozen: a call of a word function, a spread or a destructure of a getter table. */
function frozenUse(node: ts.Node, facts: Facts): string | undefined {
  if (ts.isCallExpression(node)) {
    const called = nameIn(node.expression, facts.callable);
    return called === undefined ? undefined : `${called}()`;
  }
  if (ts.isSpreadAssignment(node) || ts.isSpreadElement(node)) {
    const spread = nameIn(node.expression, facts.tables);
    return spread === undefined ? undefined : `...${spread}`;
  }
  if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
    const table = nameIn(node.initializer, facts.tables);
    return table === undefined
      ? undefined
      : `{ ${node.name.elements.map((one) => one.name.getText()).join(', ')} } = ${table}`;
  }
  return undefined;
}

/** The refusal: every read of the tree outside a function body in `source`, given the symbols the scope exports. */
export function frozenReads(
  file: string,
  source: string,
  symbols: WordSymbols = NO_SYMBOLS,
): Offence[] {
  return scriptsOf(file, source).flatMap((piece) => {
    const sf = sourceOf(piece);
    const facts = analyse(sf, symbols);
    const found: Offence[] = [];
    const visit = (node: ts.Node, inFunction: boolean): void => {
      const text = inFunction ? undefined : frozenUse(node, facts);
      if (text !== undefined) {
        found.push({ file, line: lineOf(node, sf, piece), text });
      }
      // a closure handed to an array iterator at module scope runs there, so its reads are frozen too
      const inside =
        inFunction ||
        (ts.isFunctionLike(node) && !runsNow(node)) ||
        ts.isClassStaticBlockDeclaration(node);
      node.forEachChild((child) => {
        visit(child, inside);
      });
    };
    visit(sf, false);
    return found;
  });
}

/**
 * The word functions and getter tables every file exports, over the whole scope `{ file → text }`: a file imports one by its
 * exported name, so the guard follows a call across files. Runs to a fixed point (a function can read the tree through another file's).
 */
export function collectWordSymbols(files: Readonly<Record<string, string>>): WordSymbols {
  const functions = new Set<string>();
  const tables = new Set<string>();
  for (let grew = true; grew;) {
    const before = functions.size + tables.size;
    for (const [file, source] of Object.entries(files)) {
      for (const piece of scriptsOf(file, source)) {
        const facts = analyse(sourceOf(piece), { functions, tables });
        facts.exportedFunctions.forEach((name) => functions.add(name));
        facts.exportedTables.forEach((name) => tables.add(name));
      }
    }
    grew = functions.size + tables.size > before;
  }
  return { functions, tables };
}
