/**
 * The words guard over the real tree (the four refusals of `words-guard.ts`, on every source of `words-scope.ts` with no
 * condition), and each refusal proved on a fixture so a guard that stopped seeing is caught. The type check of a missing
 * English key runs on a virtual program: `tsc` is the other half of «a missing translation cannot land».
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import {
  cyrillicInEnglish,
  cyrillicLiterals,
  formalAddress,
  isExempt,
  sourceFilesOf,
  twinLeaves,
} from './words-guard.ts';
import { collectWordSymbols, frozenReads } from './words-frozen.ts';
import { checkedScopes, REPO_ROOT } from './words-scope.ts';

import type { Offence } from './words-guard.ts';

const show = (found: readonly Offence[]): string[] =>
  found.map((one) => `${one.file}:${String(one.line)} ${one.text}`);

const read = (path: string): string => readFileSync(join(REPO_ROOT, path), 'utf8');

/** Every source file of the guard's scope, with its text. */
const scopeSources = (): Record<string, string> =>
  Object.fromEntries(
    checkedScopes()
      .flatMap((scope) => sourceFilesOf(scope, REPO_ROOT))
      .map((file) => [file, read(file)]),
  );

/** The files of a language's tree, repo-relative, with their text. */
const ofTree = (language: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(join(REPO_ROOT, 'packages/i18n/src', language), {
      recursive: true,
      withFileTypes: true,
    })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [
        path.slice(REPO_ROOT.length + 1).replaceAll('\\', '/'),
        readFileSync(path, 'utf8'),
      ]),
  );

describe('the real tree', () => {
  it('has no Cyrillic literal in the whole scope', () => {
    const found = Object.entries(scopeSources()).flatMap(([file, source]) =>
      cyrillicLiterals(file, source),
    );
    expect(show(found)).toEqual([]);
  });

  it('reads the tree only inside a function, through any word function or getter table of the scope', () => {
    const sources = scopeSources();
    const symbols = collectWordSymbols(sources);
    const found = Object.entries(sources).flatMap(([file, source]) =>
      frozenReads(file, source, symbols),
    );
    expect(show(found)).toEqual([]);
  });

  it('says «ти» in the whole Ukrainian tree', () => {
    const found = Object.entries(ofTree('uk')).flatMap(([file, source]) =>
      formalAddress(file, source),
    );
    expect(show(found)).toEqual([]);
  });

  it('spells no text twice in the Ukrainian tree, and no Cyrillic in the English one', () => {
    expect(show(twinLeaves(ofTree('uk')))).toEqual([]);
    const english = Object.entries(ofTree('en')).flatMap(([file, source]) =>
      cyrillicInEnglish(file, source),
    );
    expect(show(english)).toEqual([]);
  });
});

describe('refusal 1: a Cyrillic literal outside the tree', () => {
  it('sees a string, a template and a template part, but not a comment or a Latin text', () => {
    const source = [
      '// «коментар» is never read',
      "const a = 'Привіт';",
      'const b = `Кадр ${String(1)}`;',
      "const c = 'hello';",
      'const d = `${String(1)} ${a}`;',
    ].join('\n');
    // the words the source holds, as data: what the guard must report
    const [hello, frame] = ['Привіт', 'Кадр'];
    expect(show(cyrillicLiterals('x.ts', source))).toEqual([`x.ts:2 ${hello}`, `x.ts:3 ${frame}`]);
  });

  it('sees a template text, a static attribute, an interpolated string and a directive string of a .vue file', () => {
    const source = [
      '<script setup lang="ts">',
      "const title = 'Заголовок';",
      '</script>',
      '<template>',
      '  <p title="Підказка">Текст</p>',
      "  <i>{{ ok ? 'Так' : 'ні' }}</i>",
      '  <b :aria-label="`Закрити ${title}`" />',
      '  <u>latin</u>',
      '</template>',
    ].join('\n');
    const texts = ['Заголовок', 'Підказка', 'Текст', 'Так', 'ні', 'Закрити'];
    expect(cyrillicLiterals('x.vue', source).map((one) => one.text)).toEqual(texts);
  });

  it('leaves the files that are out of scope by name', () => {
    expect(
      [
        'apps/web/src/a/b.test.ts',
        'apps/web/src/testing/x.ts',
        'apps/web/src/pages/p-kit/x.ts',
        'packages/contracts/src/names.ts',
      ].every(isExempt),
    ).toBe(true);
    expect(isExempt('apps/web/src/widgets/c-gallery/index.ts')).toBe(false);
  });
});

describe('refusal 2: a read of the language outside a function', () => {
  const imports = "import { f, w as words } from '../../shared/i18n/index.ts';\n";

  it('refuses a read at module scope and in the top level of a script setup, as imported or aliased', () => {
    expect(
      show(frozenReads('x.ts', `${imports}const LABEL = words().a;\nconst D = f().day(1);`)),
    ).toEqual(['x.ts:2 words()', 'x.ts:3 f()']);
    const vue = `<script setup lang="ts">\n${imports}const label = words().a;\n</script>\n<template><i /></template>`;
    expect(show(frozenReads('x.vue', vue))).toEqual(['x.vue:3 words()']);
  });

  it('accepts a read inside a function, a method or a computed callback, and a local called w', () => {
    const source = `${imports}export const label = () => words().a;
export function view() { return { text: f().day(1) }; }
const w = (): number => 1;
export const x = w();
export const c = computed(() => words().a);`;
    expect(frozenReads('x.ts', source)).toEqual([]);
  });

  it('refuses, at module scope, a call of a function that reads the tree, directly, through the file, or across files', () => {
    const own = `${imports}const label = () => words().a;
const longer = (n: number) => \`\${label()} \${String(n)}\`;
export const TITLE = longer(1);
export const NAME = label();
export const ALL = [1, 2].map((n) => longer(n));
export const lazy = () => longer(2);`;
    expect(show(frozenReads('x.ts', own))).toEqual([
      'x.ts:4 longer()',
      'x.ts:5 label()',
      'x.ts:6 longer()',
    ]);

    const files = {
      'a.ts': `${imports}export const title = (): string => words().a;`,
      'b.ts': "import { title as heading } from './a.ts';\nexport const T = heading();",
      'c.ts': "import { title } from './a.ts';\nexport const run = () => title();",
    };
    const symbols = collectWordSymbols(files);
    expect(show(frozenReads('b.ts', files['b.ts'], symbols))).toEqual(['b.ts:2 heading()']);
    expect(frozenReads('c.ts', files['c.ts'], symbols)).toEqual([]);
    expect(frozenReads('b.ts', files['b.ts'])).toEqual([]);
  });

  it('refuses, at module scope, a spread or a destructure of a table whose getters read the tree, and lets a plain table pass', () => {
    const own = `${imports}const table = { get a() { return words().a; }, b: 1 };
const plain = { a: 'x' };
export const copy = { ...table };
export const { a } = table;
export const fine = { ...plain };
export const lazy = () => ({ ...table });`;
    expect(show(frozenReads('x.ts', own))).toEqual(['x.ts:4 ...table', 'x.ts:5 { a } = table']);

    const files = {
      'a.ts': `${imports}export const table = { get a() { return words().a; } };`,
      'b.ts':
        "import { table } from './a.ts';\nexport const copy = [...Object.keys(table)];\nexport const all = { ...table };",
    };
    expect(show(frozenReads('b.ts', files['b.ts'], collectWordSymbols(files)))).toEqual([
      'b.ts:3 ...table',
    ]);
  });
});

describe('the seeds that stay in Ukrainian by name', () => {
  const PROJECT_FILE = 'packages/contracts/src/project.ts';
  const LIBRARY_FILE = 'packages/contracts/src/library.ts';
  const word = 'Слово';
  const linesOf = (file: string, source: string): number[] =>
    cyrillicLiterals(file, source).map((one) => one.line);

  it('lets the seeded names pass, and refuses the same text anywhere else in those files', () => {
    expect(linesOf(PROJECT_FILE, `export const DEFAULT_PROJECT_NAME = '${word}';`)).toEqual([]);
    const negatives = `export const BUILTIN_NEGATIVES = [{ id: 'a', name: '${word}', text: 'x' }];\nconst label = '${word}';`;
    expect(linesOf(LIBRARY_FILE, negatives)).toEqual([2]);
    expect(linesOf('apps/server/src/x.ts', `const NOTES = '${word}';`)).toEqual([1]);
  });
});

describe('refusal 3: the same text twice in the Ukrainian tree', () => {
  it('refuses a second spelling and lets a reference, a function and a plural form pass', () => {
    const one = "export const a = { undo: 'Скасувати', n: { x: 'Готово' } };";
    const two = [
      "import { a } from './a.ts';",
      'export const b = {',
      "  cancel: 'Скасувати',",
      '  undo: a.undo,',
      '  done: (n: number) => `Готово ${String(n)}`,',
      "  frame: (n: number) => count('uk', n, { one: 'Готово', few: 'x', many: 'y' }),",
      '};',
    ].join('\n');
    const cancel = 'Скасувати';
    expect(show(twinLeaves({ 'a.ts': one, 'b.ts': two }))).toEqual([
      `b.ts:0 cancel says «${cancel}» as a.ts: undo does`,
    ]);
  });
});

describe('refusal 4: Cyrillic in the English tree', () => {
  it('refuses a word left in Ukrainian, in a string or a template', () => {
    const source =
      "export const x = { a: 'Cancel', b: 'Скасувати', c: (n: number) => `${String(n)} кадрів` };";
    const left = ['Скасувати', 'кадрів'];
    expect(cyrillicInEnglish('en/x.ts', source).map((one) => one.text)).toEqual(left);
  });
});

describe('refusal 5: «Ви» in the Ukrainian tree', () => {
  it('refuses the pronoun, «ваш…», «Оберіть» and «Натисніть» as whole words, and lets «ти», a longer word and a listed quote pass', () => {
    const source = [
      'export const x = {',
      "  a: 'Оберіть теку',",
      '  b: (n: number) => `Лишилося ваших файлів: ${String(n)}`,',
      "  c: 'Коли ви входите',",
      "  d: 'Обери теку, твої файли',",
      "  e: 'навіть Вишня і Вашингтон',",
      "  f: 'У налаштуваннях натисни «Натисніть тут»',",
      '};',
    ].join('\n');
    const found = formalAddress('uk/x.ts', source, ['«Натисніть тут»']);
    expect(found.map((one) => one.line)).toEqual([2, 3, 4]);
  });
});

describe('a missing English word fails tsc', () => {
  /** The path as the compiler spells it: forward slashes. */
  const posix = (path: string): string => path.replaceAll('\\', '/');
  const WORDS = posix(join(REPO_ROOT, 'packages/i18n/src/words.ts'));
  const PLURAL = posix(join(REPO_ROOT, 'packages/i18n/src/plural.ts'));
  const DIR = posix(join(REPO_ROOT, 'scripts/checks/__words_fixture__'));
  const UK = [
    "export const uk = { a: 'Скасувати', f: (n: number): string => String(n), nest: { b: 'Так' } };",
  ].join('\n');
  const en = (body: string): string =>
    `import type { Words } from '${WORDS}';\nimport type { uk } from './uk.ts';\n${body}`;
  const FIXTURES: Record<string, string> = {
    'uk.ts': UK,
    'good.ts': en(
      "export const e = { a: 'Cancel', f: (n: number): string => String(n), nest: { b: 'Yes' } } satisfies Words<typeof uk>;",
    ),
    'missing-key.ts': en(
      "export const e = { a: 'Cancel', f: (n: number): string => String(n) } satisfies Words<typeof uk>;",
    ),
    'missing-nested-key.ts': en(
      "export const e = { a: 'Cancel', f: (n: number): string => String(n), nest: {} } satisfies Words<typeof uk>;",
    ),
    'extra-argument.ts': en(
      "export const e = { a: 'Cancel', f: (n: number, m: number): string => String(n + m), nest: { b: 'Yes' } } satisfies Words<typeof uk>;",
    ),
    'wrong-plural-form.ts': `import { count } from '${PLURAL}';\nexport const e = (n: number): string => count('en', n, { one: 'frame', few: 'frames', many: 'frames' });`,
  };

  const errors = (): Record<string, number> => {
    const files = Object.fromEntries(
      Object.entries(FIXTURES).map(([name, text]) => [`${DIR}/${name}`, text]),
    );
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      skipLibCheck: true,
      types: [],
      lib: ['lib.esnext.d.ts'],
    };
    const real = ts.createCompilerHost(options);
    const host: ts.CompilerHost = {
      ...real,
      readFile: (path) => files[posix(path)] ?? real.readFile(path),
      fileExists: (path) => posix(path) in files || real.fileExists(path),
      directoryExists: (path) => posix(path) === DIR || (real.directoryExists?.(path) ?? false),
      getSourceFile: (path, languageVersion, ...rest) => {
        const text = files[posix(path)];
        return text === undefined
          ? real.getSourceFile(path, languageVersion, ...rest)
          : ts.createSourceFile(path, text, languageVersion, true);
      },
    };
    const program = ts.createProgram(Object.keys(files), options, host);
    return Object.fromEntries(
      Object.keys(FIXTURES).map((name) => [
        name,
        ts
          .getPreEmitDiagnostics(program, program.getSourceFile(`${DIR}/${name}`))
          .filter((one) => one.category === ts.DiagnosticCategory.Error).length,
      ]),
    );
  };

  it('accepts a complete English file and refuses a missing key, a missing nested key, an extra argument and a wrong plural form', () => {
    const counts = errors();
    expect(counts['good.ts']).toBe(0);
    for (const bad of [
      'missing-key.ts',
      'missing-nested-key.ts',
      'extra-argument.ts',
      'wrong-plural-form.ts',
    ]) {
      expect(counts[bad], bad).toBeGreaterThan(0);
    }
  });
});
