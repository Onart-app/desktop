/**
 * The rule that keeps a component's template free of arithmetic: one case a class (binary arithmetic, a string join, `Math`, a
 * number method, a number conversion), and a message that names the file.
 */
import { ESLint } from 'eslint';
import pluginVue from 'eslint-plugin-vue';
import { describe, expect, it } from 'vitest';

import { figuresPlugin } from './no-template-arithmetic.ts';
import { REPO_ROOT } from './words-scope.ts';

const eslint = new ESLint({
  cwd: REPO_ROOT,
  overrideConfigFile: true,
  overrideConfig: [
    ...pluginVue.configs['flat/base'],
    {
      files: ['apps/web/**/*.vue'],
      plugins: { figures: figuresPlugin },
      linterOptions: { noInlineConfig: true },
      rules: { 'figures/no-template-arithmetic': 'error' },
    },
  ],
});

const FILE = 'apps/web/src/widgets/c-checked/index.vue';

const lint = async (template: string): Promise<{ file: string; rules: string[] }> => {
  const [result] = await eslint.lintText(`<template>${template}</template>`, {
    filePath: `${REPO_ROOT}/${FILE}`,
  });
  return {
    file: result?.filePath.replaceAll('\\', '/') ?? '',
    rules: (result?.messages ?? []).map((message) => message.ruleId ?? message.message),
  };
};

const RULE = 'figures/no-template-arithmetic';

describe('no-template-arithmetic', () => {
  it('refuses binary arithmetic in a text, a binding and a handler, naming the file', async () => {
    const found = await lint('<p :title="done / total" @click="pick(index + 1)">{{ a * 100 }}</p>');
    expect(found.rules).toEqual([RULE, RULE, RULE]);
    expect(found.file.endsWith(FILE)).toBe(true);
  });

  it('refuses Math, a number method and a number conversion', async () => {
    const found = await lint(
      '<p :a="Math.round(x)" :b="x.toFixed(1)" :c="xs.reduce(f, 0)" :d="Number(x)" :e="parseInt(x)" />',
    );
    expect(found.rules).toEqual([RULE, RULE, RULE, RULE, RULE]);
  });

  it('lets a string join, a comparison, a unary minus and String() pass', async () => {
    const found = await lint(
      `<p :a="'a' + b" :b="x + 'px'" :c="\`\${a}b\` + c" :d="a < b && c === d" :e="-x" :f="String(x)" />`,
    );
    expect(found.rules).toEqual([]);
  });

  it('is not switched off by a comment', async () => {
    const found = await lint(
      '<!-- eslint-disable-next-line figures/no-template-arithmetic --><p :a="x + y" />',
    );
    expect(found.rules).toContain(RULE);
  });
});
