import { describe, expect, it } from 'vitest';

import { composeSystemPrompt, headOf, promptTargetOf, tailOf } from '../domain/system-prompt.ts';
import { fakeLlmSettings, makeFakeLlm, messageText } from '../testing/index.ts';
import { makeCorrectPrompt, makeDescribePrompt } from './prompt-use-cases.ts';

import type { LoraBrief, LoraBriefSource, PromptManifestSource } from './ports.ts';
import type { Manifest } from '@onart/contracts';

const ANSWER = '<positive>a red fox in snow</positive><negative>blur, watermark</negative>';
const ONE_BLOCK = '<positive>a red fox in snow</positive>';

describe("the user's own texts of the modes", () => {
  const OWN = 'Write like a poet.';
  const systemOf = (llm: ReturnType<typeof makeFakeLlm>, call = 0): string => {
    const system = llm.chats[call]?.messages[0];
    return system === undefined ? '' : messageText(system);
  };

  it('an edit changes the next call and nothing earlier, with no rebuild of the use case', async () => {
    const llm = makeFakeLlm({ reply: ONE_BLOCK });
    let texts: { edit?: string } = {};
    const correct = makeCorrectPrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings({ model: 'm' })),
      texts: () => texts,
    });
    await correct({ positive: 'fox' });
    texts = { edit: OWN };
    await correct({ positive: 'fox' });
    texts = {};
    await correct({ positive: 'fox' });

    expect(systemOf(llm, 0)).toBe(composeSystemPrompt({ mode: 'edit', negative: 'closed' }));
    expect(systemOf(llm, 1)).toContain(OWN);
    expect(systemOf(llm, 1)).not.toContain(
      composeSystemPrompt({ mode: 'edit', negative: 'closed' }),
    );
    expect(systemOf(llm, 2)).toBe(systemOf(llm, 0));
  });

  it('keeps the answer format, the negative rule and the LoRA rule after any edit, and the answer still parses', async () => {
    const llm = makeFakeLlm({ reply: ANSWER });
    const briefs: LoraBriefSource = () =>
      Promise.resolve([{ label: 'X', triggerWords: ['zq'] } satisfies LoraBrief]);
    const correct = makeCorrectPrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings({ model: 'm' })),
      briefs,
      texts: () => ({ create: 'Anything at all, even "OUTPUT" and JSON talk.', edit: '  ' }),
    });
    const result = await correct({
      positive: '',
      negative: '',
      instruction: 'a fox',
      model: 'fake-model',
      loras: [{ name: 'x.safetensors', strength: 1 }],
    });

    const system = systemOf(llm);
    const own = 'Anything at all, even "OUTPUT" and JSON talk.';
    expect(system).toBe(
      [
        headOf('create', { negative: 'new', loras: true }),
        own,
        tailOf({ negative: 'new', loras: true }),
      ].join('\n\n'),
    );
    expect(result.positive).toContain('a red fox in snow');
    expect(result.negative).toBe('blur, watermark');

    // a blank text is no text: the shipped one runs
    const edited = makeFakeLlm({ reply: ONE_BLOCK });
    await makeCorrectPrompt({
      llm: edited,
      settings: () => Promise.resolve(fakeLlmSettings({ model: 'm' })),
      texts: () => ({ edit: '  ' }),
    })({ positive: 'fox' });
    expect(systemOf(edited)).toBe(composeSystemPrompt({ mode: 'edit', negative: 'closed' }));
  });

  it('the description reads its own text and keeps its format', async () => {
    const llm = makeFakeLlm({ reply: ONE_BLOCK });
    await makeDescribePrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings({ model: 'm' })),
      picture: () => Promise.resolve('data:image/jpeg;base64,AA=='),
      texts: () => ({ describe: OWN }),
    })({ frameId: 'f' as never });
    const system = systemOf(llm);
    expect(system).toContain(OWN);
    expect(system).toContain('OUTPUT.');
  });

  it('asks the source for the set of the call’s project, the description’s too', async () => {
    const asked: (string | undefined)[] = [];
    const texts = (projectId?: string) => {
      asked.push(projectId);
      return {};
    };
    const settings = () => Promise.resolve(fakeLlmSettings({ model: 'm' }));
    await makeCorrectPrompt({ llm: makeFakeLlm({ reply: ONE_BLOCK }), settings, texts })({
      positive: 'fox',
      projectId: 'prj_aaaaaaaaaa',
    });
    await makeDescribePrompt({
      llm: makeFakeLlm({ reply: ONE_BLOCK }),
      settings,
      picture: () => Promise.resolve('data:image/jpeg;base64,AA=='),
      texts,
    })({ frameId: 'f' as never, projectId: 'prj_bbbbbbbbbb' });
    await makeCorrectPrompt({ llm: makeFakeLlm({ reply: ONE_BLOCK }), settings, texts })({
      positive: 'fox',
    });
    expect(asked).toEqual(['prj_aaaaaaaaaa', 'prj_bbbbbbbbbb', undefined]);
  });
});

describe('the model a call writes for', () => {
  const STRICT = {
    label: 'Strict-1',
    features: { negative: false, transparent: false, seed: true },
    modes: { t2i: {} },
  } as unknown as Manifest;
  const manifests: PromptManifestSource = (id) => (id === 'strict-1' ? STRICT : undefined);
  const correct = (llm: ReturnType<typeof makeFakeLlm>) =>
    makeCorrectPrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings({ model: 'm' })),
      manifests,
    });

  it('takes what the model takes for the system prompt from its manifest, never its name', async () => {
    const llm = makeFakeLlm({ reply: ONE_BLOCK });
    await correct(llm)({ positive: 'fox', model: 'strict-1' });

    const system = llm.chats[0]?.messages[0];
    const text = system === undefined ? '' : messageText(system);
    expect(text).toBe(
      composeSystemPrompt({ mode: 'edit', negative: 'closed' }, { target: promptTargetOf(STRICT) }),
    );
    expect(text).toContain('This model ignores a negative prompt');
    expect(text).not.toContain('Strict-1');
  });

  it('writes for no particular model when the call names none or the registry does not know it', async () => {
    for (const model of [undefined, 'gone' as never]) {
      const llm = makeFakeLlm({ reply: ONE_BLOCK });
      await correct(llm)({ positive: 'fox', model });
      const system = llm.chats[0]?.messages[0];
      expect(system === undefined ? '' : messageText(system)).toBe(
        composeSystemPrompt({ mode: 'edit', negative: 'closed' }),
      );
    }
  });
});
