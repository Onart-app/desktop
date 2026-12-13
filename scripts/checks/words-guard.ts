/**
 * The words guard (`words-guard.test.ts`): every text a person reads comes from the translation trees of `packages/i18n`.
 * Five refusals, each a pure function over a source text so a fixture can prove it:
 *
 * 1. {@link cyrillicLiterals}: a string, template or template text with Cyrillic outside `packages/i18n/src/uk`;
 * 2. `frozenReads` (`words-frozen.ts`): a call of a function that reads `w()` or `f()`, or a spread or destructure of a getter table, outside a function body;
 * 3. {@link twinLeaves}: two string leaves of the Ukrainian tree with the same text (a deliberate twin is a reference);
 * 4. {@link cyrillicInEnglish}: Cyrillic in the English tree (a word copied and not translated);
 * 5. {@link formalAddress}: «Ви», «ваш…», «Оберіть» or «Натисніть» in the Ukrainian tree (the studio says «ти»).
 *
 * Comments are never read (they are not nodes). `.vue` files are read through `vue/compiler-sfc`: the script blocks as
 * TypeScript, the template's text, static attributes and expressions.
 */
import '../node-guard.ts';

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { parse } from 'vue/compiler-sfc';
import ts from 'typescript';

import { lineOf, scriptsOf, sourceOf } from './words-source.ts';

import type { Scope } from './words-scope.ts';
import type { Offence } from './words-source.ts';

export type { Offence };

const CYRILLIC = /\p{Script=Cyrillic}/u;

/** The files the guard never reads, by name: tests, fakes, the developer page, transliteration, stop words, migrations. */
const EXEMPT: readonly RegExp[] = [
  /\.test\.ts$/,
  /(^|\/)testing\//,
  /^apps\/web\/src\/pages\/p-kit\//,
  /^packages\/contracts\/src\/names\.ts$/,
  /^packages\/core\/src\/library\/domain\/text\.ts$/,
  /\/migrations\/.*\.sql$/,
];

/**
 * The Cyrillic literals that stay by name: a variable declared in a given file, and inside it the literals of one property when
 * `property` is set. They are data the user keeps: the seeds a database holds under these names.
 */
const SEEDS: readonly { file: RegExp; declaration: string; property?: string }[] = [
  { file: /^packages\/contracts\/src\/project\.ts$/, declaration: 'DEFAULT_PROJECT_NAME' },
  {
    file: /^packages\/contracts\/src\/library\.ts$/,
    declaration: 'BUILTIN_NEGATIVES',
    property: 'name',
  },
];

/** Whether a literal of `file` stands in one of the {@link SEEDS}. */
function isSeed(file: string, node: ts.Node): boolean {
  const seeds = SEEDS.filter((seed) => seed.file.test(file));
  if (seeds.length === 0) {
    return false;
  }
  let property: string | undefined;
  for (let up: ts.Node = node; !ts.isSourceFile(up); up = up.parent) {
    if (ts.isPropertyAssignment(up) && property === undefined) {
      property = up.name.getText();
    }
    if (ts.isVariableDeclaration(up)) {
      const name = up.name.getText();
      return seeds.some(
        (seed) =>
          seed.declaration === name && (seed.property === undefined || seed.property === property),
      );
    }
  }
  return false;
}

/** Whether the guard skips the file at `path` (repo-relative). */
export const isExempt = (path: string): boolean => EXEMPT.some((pattern) => pattern.test(path));

/** The text of every string literal, template literal and template part of a node's tree, with the node it stands on. */
function textsOf(sf: ts.SourceFile): { node: ts.Node; text: string }[] {
  const found: { node: ts.Node; text: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      found.push({ node, text: node.text });
    }
    node.forEachChild(visit);
  };
  visit(sf);
  return found;
}

/** The nodes of a compiler-core template tree: an element has `children` and `props`; text, an interpolation and an expression have content. */
interface TemplateNode {
  readonly type: number;
  readonly content?: string | TemplateNode;
  readonly children?: readonly TemplateNode[];
  readonly props?: readonly TemplateProp[];
  readonly loc: { readonly start: { readonly line: number } };
}
interface TemplateProp {
  readonly type: number;
  readonly value?: { readonly content: string };
  readonly exp?: { readonly content: string };
  readonly loc: { readonly start: { readonly line: number } };
}

const TEXT = 2;
const INTERPOLATION = 5;
const ATTRIBUTE = 6;
const DIRECTIVE = 7;

/** The literals a directive's or an interpolation's expression holds; an expression that does not parse as one counts whole. */
function expressionTexts(expression: string): string[] {
  const sf = ts.createSourceFile('expression.ts', `(${expression});`, ts.ScriptTarget.Latest, true);
  const broken = (sf as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics;
  return broken !== undefined && broken.length > 0
    ? [expression]
    : textsOf(sf).map((one) => one.text);
}

/** Every text of a template: its text nodes, static attribute values, and the literals of interpolations and directives. */
function templateLiterals(file: string, source: string): Offence[] {
  const { descriptor } = parse(source, { filename: file });
  const found: Offence[] = [];
  const add = (line: number, text: string): void => {
    if (CYRILLIC.test(text)) {
      found.push({ file, line, text: text.trim() });
    }
  };
  const visit = (node: TemplateNode): void => {
    const line = node.loc.start.line;
    if (node.type === TEXT && typeof node.content === 'string') {
      add(line, node.content);
    }
    if (node.type === INTERPOLATION && typeof node.content === 'object') {
      expressionTexts((node.content as { content: string }).content).forEach((text) => {
        add(line, text);
      });
    }
    for (const prop of node.props ?? []) {
      if (prop.type === ATTRIBUTE && prop.value !== undefined) {
        add(prop.loc.start.line, prop.value.content);
      }
      if (prop.type === DIRECTIVE && prop.exp !== undefined) {
        expressionTexts(prop.exp.content).forEach((text) => {
          add(prop.loc.start.line, text);
        });
      }
    }
    node.children?.forEach(visit);
  };
  if (descriptor.template?.ast) {
    visit(descriptor.template.ast as unknown as TemplateNode);
  }
  return found;
}

/** Guard 1: every literal with Cyrillic in the source of `file` (a `.ts` or `.vue` text). */
export function cyrillicLiterals(file: string, source: string): Offence[] {
  const scripts = scriptsOf(file, source).flatMap((piece) => {
    const sf = sourceOf(piece);
    return textsOf(sf)
      .filter(({ node, text }) => CYRILLIC.test(text) && !isSeed(file, node))
      .map(({ node, text }) => ({ file, line: lineOf(node, sf, piece), text: text.trim() }));
  });
  return file.endsWith('.vue') ? [...scripts, ...templateLiterals(file, source)] : scripts;
}

/** The first exported object literal of a tree file (through `satisfies` and `as`), or undefined. */
function exportedTree(sf: ts.SourceFile): ts.ObjectLiteralExpression | undefined {
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      let init = declaration.initializer;
      while (init !== undefined && (ts.isSatisfiesExpression(init) || ts.isAsExpression(init))) {
        init = init.expression;
      }
      if (init !== undefined && ts.isObjectLiteralExpression(init)) {
        return init;
      }
    }
  }
  return undefined;
}

/**
 * The string leaves of a Ukrainian tree file: a property whose value is a string, found through nested objects only (a word
 * built in a function, or the forms given to `count`, is not a leaf), as `path → text`.
 */
function stringLeaves(source: string): Map<string, string> {
  const sf = ts.createSourceFile('uk.ts', source, ts.ScriptTarget.Latest, true);
  const leaves = new Map<string, string>();
  const walk = (object: ts.ObjectLiteralExpression, path: string): void => {
    for (const property of object.properties) {
      if (!ts.isPropertyAssignment(property)) {
        continue;
      }
      const name = property.name.getText(sf).replace(/^['"]|['"]$/g, '');
      const here = path === '' ? name : `${path}.${name}`;
      if (ts.isObjectLiteralExpression(property.initializer)) {
        walk(property.initializer, here);
      } else if (ts.isStringLiteralLike(property.initializer)) {
        leaves.set(here, property.initializer.text);
      }
    }
  };
  const tree = exportedTree(sf);
  if (tree !== undefined) {
    walk(tree, '');
  }
  return leaves;
}

/** Guard 3: the leaves, over several files `{ file → text }`, that spell a text another leaf spells: `file: path` of each. */
export function twinLeaves(files: Readonly<Record<string, string>>): Offence[] {
  const seen = new Map<string, string>();
  const found: Offence[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const [path, text] of stringLeaves(source)) {
      const place = `${file}: ${path}`;
      const first = seen.get(text);
      if (first === undefined) {
        seen.set(text, place);
      } else {
        found.push({ file, line: 0, text: `${path} says «${text}» as ${first} does` });
      }
    }
  }
  return found;
}

/** Guard 4: every literal of an English tree file that holds Cyrillic. */
export function cyrillicInEnglish(file: string, source: string): Offence[] {
  return cyrillicLiterals(file, source);
}

/** The words that put «Ви» (the polite plural) in a Ukrainian text, whole words in any case: the pronoun's forms, «ваш…», and the two imperatives the voice never uses. */
const FORMAL_ADDRESS =
  /(?<![\p{L}\p{N}])(ви|вас|вам|вами|ваш(?:а|е|і|у|ої|ій|ого|ому|им|ою|их|ими|ім)?|оберіть|натисніть)(?![\p{L}\p{N}])/iu;

/** The quoted labels of other programs' own screens, spelled as that program spells them; a text may hold them with a formal word. */
const QUOTED_LABELS: readonly string[] = [];

/**
 * Guard 5: every literal of a Ukrainian tree file that speaks to the person as «Ви» («ви», «ваш…», «Оберіть», «Натисніть»);
 * the studio says «ти». A label of another program that holds such a word is listed in `quoted` and passes.
 */
export function formalAddress(
  file: string,
  source: string,
  quoted: readonly string[] = QUOTED_LABELS,
): Offence[] {
  const piece = { source, lineOffset: 0 };
  const sf = sourceOf(piece);
  return textsOf(sf)
    .filter(({ text }) =>
      FORMAL_ADDRESS.test(quoted.reduce((left, label) => left.replaceAll(label, ''), text)),
    )
    .map(({ node, text }) => ({ file, line: lineOf(node, sf, piece), text: text.trim() }));
}

/** The source files of a scope, repo-relative, tests and exempt files left out. */
export function sourceFilesOf(scope: Scope, root: string): string[] {
  const all = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? all(path) : [path];
    });
  const files = scope.kind === 'file' ? [join(root, scope.path)] : all(join(root, scope.path));
  return files
    .map((file) => relative(root, file).replaceAll('\\', '/'))
    .filter((file) => /\.(ts|vue)$/.test(file) && !isExempt(file));
}

/**
 * `node scripts/checks/words-guard.ts <folder or file>…` lists the Cyrillic literals still spelled in the given sources
 * (repo-relative), one `file:line text` a line: the list a slice moves into its mirror file (skill add-words).
 */
if (import.meta.main) {
  const root = join(import.meta.dirname, '..', '..');
  const found = process.argv.slice(2).flatMap((path) => {
    const kind = /\.(ts|vue)$/.test(path) ? 'file' : 'folder';
    return sourceFilesOf({ kind, path }, root).flatMap((file) =>
      cyrillicLiterals(file, readFileSync(join(root, file), 'utf8')),
    );
  });
  for (const one of found) {
    console.log(`${one.file}:${String(one.line)} ${one.text}`);
  }
  console.log(`${String(found.length)} literal(s)`);
}
