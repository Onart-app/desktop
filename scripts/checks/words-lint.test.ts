/**
 * The template half of the words ratchet: `vue/no-bare-strings-in-template` on the components of the folders whose words moved
 * into the trees (`bareStringRules`), with the product's own terms allowed.
 */
import { ESLint } from 'eslint';
import pluginVue from 'eslint-plugin-vue';
import { describe, expect, it } from 'vitest';

import { bareStringRules } from '../../eslint-web.config.ts';
import { REPO_ROOT } from './words-scope.ts';

const eslint = new ESLint({
  cwd: REPO_ROOT,
  overrideConfigFile: true,
  overrideConfig: [
    ...pluginVue.configs['flat/base'],
    ...bareStringRules([
      { kind: 'folder', path: 'apps/web/src/widgets/c-checked' },
      { kind: 'file', path: 'apps/web/src/shared/lib/not-a-component.ts' },
    ]),
  ],
});

const problems = async (path: string, template: string): Promise<string[]> => {
  const [result] = await eslint.lintText(`<template>${template}</template>`, {
    filePath: `${REPO_ROOT}/${path}`,
  });
  return (result?.messages ?? []).map((message) => message.messageId ?? message.message);
};

const CHECKED = 'apps/web/src/widgets/c-checked/index.vue';

describe('the template ratchet', () => {
  it('refuses a text, and a title, typed into a checked component', async () => {
    expect(await problems(CHECKED, '<p>Save the frame</p>')).toEqual(['unexpected']);
    expect(await problems(CHECKED, '<i title="Close" />')).toEqual(['unexpectedInAttr']);
  });

  it('lets the product terms, units, digits and punctuation pass', async () => {
    expect(await problems(CHECKED, '<p>Onart · LoRA, 12GB VRAM (Hugging Face)</p>')).toEqual([]);
  });

  it('leaves a component of a folder whose words have not moved alone', async () => {
    expect(await problems('apps/web/src/widgets/c-other/index.vue', '<p>Save</p>')).toEqual([]);
  });
});
