import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { answerSchema, composeSystemPrompt } from '../domain/system-prompt.ts';
import { buildDescribeMessages, REMINDER } from '../domain/messages.ts';
import { fakeLlmSettings, makeFakeLlm, messageText } from '../testing/index.ts';
import { makeCorrectPrompt, makeDescribePrompt } from './prompt-use-cases.ts';

import type { LlmMessage } from '../domain/messages.ts';
import type { CorrectPrompt } from './prompt-use-cases.ts';
import type { LlmSettings, LoraBrief, LoraBriefSource } from './ports.ts';

const ANSWER = '<positive>a red fox in snow</positive><negative>blur, watermark</negative>';
const ONE_BLOCK = '<positive>a red fox in snow</positive>';

const correctWith = (llm: ReturnType<typeof makeFakeLlm>, settings: Partial<LlmSettings> = {}) =>
  makeCorrectPrompt({ llm, settings: () => Promise.resolve(fakeLlmSettings(settings)) });

const codeOf = async (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => undefined,
    (error: unknown) => (error instanceof AppError ? error.code : error),
  );

/** The user message the fake LLM got, without the format reminder every message ends with. */
const userBlocks = (llm: ReturnType<typeof makeFakeLlm>): string | undefined => {
  const user = llm.chats[0]?.messages[1];
  return user === undefined ? undefined : messageText(user).replace(`\n${REMINDER}`, '');
};

describe('makeCorrectPrompt', () => {
  it('asks the configured model at the configured temperature and returns both prompts', async () => {
    const llm = makeFakeLlm({ reply: ANSWER });
    const correct = correctWith(llm, { model: 'qwen3.5-9b', temperature: 0.9 });

    const result = await correct({ positive: 'fox', negative: 'blur', instruction: 'snowy' });

    expect(result).toEqual({ positive: 'a red fox in snow', negative: 'blur, watermark' });
    expect(llm.chats).toHaveLength(1);
    const [request] = llm.chats;
    expect(request?.model).toBe('qwen3.5-9b');
    expect(request?.temperature).toBe(0.9);
    expect(userBlocks(llm)).toContain('<instruction>snowy</instruction>');
    expect(llm.modelCalls.count).toBe(0);
  });

  describe('the four cases', () => {
    const systemOf = (llm: ReturnType<typeof makeFakeLlm>): string | undefined => {
      const system = llm.chats[0]?.messages[0];
      return system === undefined ? undefined : messageText(system);
    };

    it('create: the brief alone, one block back', async () => {
      const llm = makeFakeLlm({ reply: ONE_BLOCK });
      const result = await correctWith(llm, { model: 'm' })({ positive: '', instruction: 'a fox' });
      expect(result).toEqual({ positive: 'a red fox in snow' });
      expect(systemOf(llm)).toBe(composeSystemPrompt({ mode: 'create', negative: 'closed' }));
      expect(userBlocks(llm)).toBe('<instruction>a fox</instruction>');
    });

    it('create with an open negative: both written, an empty new negative is fine', async () => {
      const llm = makeFakeLlm({ reply: ANSWER });
      const correct = correctWith(llm, { model: 'm' });
      expect(await correct({ positive: ' ', negative: '', instruction: 'a fox' })).toEqual({
        positive: 'a red fox in snow',
        negative: 'blur, watermark',
      });
      expect(systemOf(llm)).toBe(composeSystemPrompt({ mode: 'create', negative: 'new' }));

      const bare = makeFakeLlm({ reply: '<positive>a fox</positive><negative></negative>' });
      expect(
        await correctWith(bare, { model: 'm' })({ positive: '', negative: '', instruction: 'x' }),
      ).toEqual({ positive: 'a fox', negative: '' });
    });

    it('edit: one block back, an empty instruction means improve', async () => {
      const llm = makeFakeLlm({ reply: ONE_BLOCK });
      expect(await correctWith(llm, { model: 'm' })({ positive: 'fox' })).toEqual({
        positive: 'a red fox in snow',
      });
      expect(systemOf(llm)).toBe(composeSystemPrompt({ mode: 'edit', negative: 'closed' }));
      expect(userBlocks(llm)).toBe('<positive>fox</positive>\n<instruction></instruction>');
    });

    it('edit with an open negative: both edited', async () => {
      const llm = makeFakeLlm({ reply: ANSWER });
      const result = await correctWith(llm, { model: 'm' })({
        positive: 'fox',
        negative: 'blur',
        instruction: 'snowy',
      });
      expect(result).toEqual({ positive: 'a red fox in snow', negative: 'blur, watermark' });
      expect(systemOf(llm)).toBe(composeSystemPrompt({ mode: 'edit', negative: 'edit' }));
    });
  });

  it('never returns a negative for a closed one, even when the reply has one', async () => {
    const llm = makeFakeLlm({ reply: ANSWER });
    const result = await correctWith(llm, { model: 'm' })({ positive: 'fox' });
    expect(result).toEqual({ positive: 'a red fox in snow' });
    expect('negative' in result).toBe(false);
  });

  it('reads the settings on every call, so a change applies to the next correction', async () => {
    const llm = makeFakeLlm({ reply: ONE_BLOCK });
    let model = 'first';
    const correct = makeCorrectPrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings({ model })),
    });
    await correct({ positive: 'fox' });
    model = 'second';
    await correct({ positive: 'fox' });
    expect(llm.chats.map((chat) => chat.model)).toEqual(['first', 'second']);
  });

  it('takes the first listed model when none is configured', async () => {
    const llm = makeFakeLlm({ reply: ANSWER, models: ['local-a', 'local-b'] });
    await correctWith(llm)({ positive: 'fox', negative: 'blur' });
    expect(llm.chats[0]?.model).toBe('local-a');
  });

  it('is LLM_UNAVAILABLE when no model is configured and the server lists none', async () => {
    const llm = makeFakeLlm({ reply: ANSWER, models: [] });
    expect(await codeOf(correctWith(llm)({ positive: 'fox' }))).toBe('LLM_UNAVAILABLE');
    expect(llm.chats).toEqual([]);
  });

  it('passes the client failure through', async () => {
    const down = new AppError('LLM_UNAVAILABLE', 'down');
    const llm = makeFakeLlm({ fail: down });
    expect(await codeOf(correctWith(llm, { model: 'm' })({ positive: 'fox' }))).toBe(
      'LLM_UNAVAILABLE',
    );
  });

  it.each([
    ['a reply without the blocks', 'Here you go: a red fox', { positive: 'fox', negative: 'b' }],
    [
      'an empty positive in an edit',
      '<positive> </positive><negative>b</negative>',
      { positive: 'fox', negative: 'b' },
    ],
    [
      'an empty edited negative',
      '<positive>a</positive><negative></negative>',
      { positive: 'fox', negative: 'blur' },
    ],
    ['a missing asked negative', '<positive>a</positive>', { positive: 'fox', negative: '' }],
  ])('is LLM_BAD_OUTPUT on %s and returns nothing', async (_name, reply, input) => {
    const llm = makeFakeLlm({ reply });
    expect(await codeOf(correctWith(llm, { model: 'm' })(input))).toBe('LLM_BAD_OUTPUT');
  });

  it('answers after a reasoning model finished thinking', async () => {
    const llm = makeFakeLlm({
      reply: `<think>draft <positive>x</positive><negative>y</negative></think>${ANSWER}`,
    });
    const result = await correctWith(llm, { model: 'm' })({ positive: 'fox', negative: 'blur' });
    expect(result.positive).toBe('a red fox in snow');
  });
});

describe('sampling', () => {
  const SAMPLING = { topP: 0.8, topK: 20, minP: 0, presencePenalty: 1 };

  // The settings carry the sampling and the client reads it from them at the wire: the request names the temperature only,
  // so the values are not copied twice.
  it('puts the temperature on the correction request and leaves the sampling to the settings', async () => {
    const llm = makeFakeLlm({ reply: ANSWER });
    await correctWith(llm, { model: 'onart-llm', temperature: 0.7, sampling: SAMPLING })({
      positive: '',
      instruction: 'a fox',
    });
    expect(llm.chats[0]).toMatchObject({ model: 'onart-llm', temperature: 0.7 });
    expect(llm.chats[0]).not.toHaveProperty('sampling');
  });
});

describe('makeDescribePrompt', () => {
  const FRAME = 'frm_0123456789' as const;
  const PICTURE = 'data:image/jpeg;base64,AAAA';
  const REPLY = JSON.stringify({
    positive: 'A red fox in snow.',
    note: 'Described: a fox in snow.',
  });

  const describeWith = (
    llm: ReturnType<typeof makeFakeLlm>,
    pictures: string[] = [],
    settings: Partial<LlmSettings> = { model: 'm' },
  ) =>
    makeDescribePrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings(settings)),
      picture: (id) => {
        pictures.push(id);
        return Promise.resolve(PICTURE);
      },
    });

  it('sends the frame’s picture with the describe prompt and the closed-negative schema, and returns the prompt and the note', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const pictures: string[] = [];

    const result = await describeWith(llm, pictures, { model: 'qwen', temperature: 0.8 })({
      frameId: FRAME,
    });

    expect(result).toEqual({ positive: 'A red fox in snow.', note: 'Described: a fox in snow.' });
    expect(pictures).toEqual([FRAME]);
    expect(llm.chats).toEqual([
      {
        model: 'qwen',
        temperature: 0.8,
        messages: buildDescribeMessages(PICTURE),
        schema: answerSchema({ negative: 'closed' }),
      },
    ]);
    // the picture goes first as an image part, then the request text
    expect(buildDescribeMessages(PICTURE)[1]?.content).toEqual([
      { type: 'image_url', image_url: { url: PICTURE } },
      {
        type: 'text',
        text: 'Write the prompt for this picture.\nAnswer with the JSON object only.',
      },
    ]);
  });

  it('leaves the note out when the model wrote none, and reads a bare paragraph like the helper', async () => {
    const bare =
      'A red fox stands in deep snow at dawn and looks toward the camera with calm eyes.';
    const llm = makeFakeLlm({ reply: bare });
    const result = await describeWith(llm)({ frameId: FRAME });
    expect(result).toEqual({ positive: bare });
    expect('note' in result).toBe(false);
  });

  it('passes the picture’s and the client’s failures through, asking the model for nothing when the picture is gone', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const gone = makeDescribePrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings({ model: 'm' })),
      picture: () => Promise.reject(new AppError('NOT_FOUND', 'no frame')),
    });
    expect(await codeOf(gone({ frameId: FRAME }))).toBe('NOT_FOUND');
    expect(llm.chats).toEqual([]);

    const down = makeFakeLlm({ fail: new AppError('LLM_UNAVAILABLE', 'no projector') });
    expect(await codeOf(describeWith(down)({ frameId: FRAME }))).toBe('LLM_UNAVAILABLE');
  });

  it.each([
    ['a short remark (a refusal)', 'I cannot help with that.'],
    ['an empty prompt', JSON.stringify({ positive: ' ', note: 'x' })],
  ])('is LLM_BAD_OUTPUT on %s', async (_name, reply) => {
    expect(await codeOf(describeWith(makeFakeLlm({ reply }))({ frameId: FRAME }))).toBe(
      'LLM_BAD_OUTPUT',
    );
  });
});

describe('LoRAs in the helper', () => {
  const FRAME = 'frm_0123456789' as const;
  const BRIEFS: LoraBrief[] = [
    { label: 'Darkbrush', triggerWords: ['darkbrush style'], notes: 'Dark ink-wash style.' },
  ];
  const asked: { model: string; names: string[] }[] = [];
  const source: LoraBriefSource = (model, uses) => {
    asked.push({ model, names: uses.map((use) => use.name) });
    return Promise.resolve(BRIEFS);
  };
  const settings = () => Promise.resolve(fakeLlmSettings({ model: 'm' }));
  const REPLY = JSON.stringify({ positive: 'A red fox in snow.', note: 'Changed: fox.' });

  const messageOf = (llm: ReturnType<typeof makeFakeLlm>, index: number): string => {
    const message: LlmMessage | undefined = llm.chats[0]?.messages[index];
    return message === undefined ? '' : messageText(message);
  };
  const systemOf = (llm: ReturnType<typeof makeFakeLlm>): string => messageOf(llm, 0);

  it('correct: the block sits before the instruction, the rule is in the system prompt, the guard fills the trigger', async () => {
    asked.length = 0;
    const llm = makeFakeLlm({ reply: REPLY });
    const result = await makeCorrectPrompt({ llm, settings, briefs: source })({
      positive: 'a fox',
      instruction: 'snowy',
      model: 'fake-model',
      loras: [{ name: 'dark.safetensors', strength: 0.8 }],
    });

    expect(asked).toEqual([{ model: 'fake-model', names: ['dark.safetensors'] }]);
    const user = userBlocks(llm) ?? '';
    expect(user.indexOf('<loras>')).toBeGreaterThan(user.indexOf('<positive>'));
    expect(user.indexOf('<loras>')).toBeLessThan(user.indexOf('<instruction>'));
    expect(user).toContain('Trigger words: darkbrush style');
    expect(systemOf(llm)).toContain('THE LORAS');
    expect(result.positive).toBe('darkbrush style, A red fox in snow.');
  });

  it('reports what the block came to, once per call, in both paths and never without LoRAs', async () => {
    const reports: unknown[] = [];
    const onBlock = (info: unknown): void => void reports.push(info);
    const loras = [{ name: 'dark.safetensors' }];
    await makeCorrectPrompt({
      llm: makeFakeLlm({ reply: REPLY }),
      settings,
      briefs: source,
      onBlock,
    })({
      positive: 'a fox',
      model: 'fake-model',
      loras,
    });
    await makeDescribePrompt({
      llm: makeFakeLlm({ reply: REPLY }),
      settings,
      picture: () => Promise.resolve('data:image/jpeg;base64,AAAA'),
      briefs: source,
      onBlock,
    })({ frameId: FRAME, model: 'fake-model', loras });
    await makeCorrectPrompt({
      llm: makeFakeLlm({ reply: REPLY }),
      settings,
      briefs: source,
      onBlock,
    })({
      positive: 'a fox',
    });

    expect(reports).toHaveLength(2);
    expect(reports[0]).toEqual({
      loras: 1,
      blockChars: expect.any(Number) as number,
      trimmed: false,
    });
    expect(JSON.stringify(reports)).not.toContain('Dark ink-wash');
  });

  it('describe: the block goes in the text part before the request, the same guard applies', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const result = await makeDescribePrompt({
      llm,
      settings,
      picture: () => Promise.resolve('data:image/jpeg;base64,AAAA'),
      briefs: source,
    })({ frameId: FRAME, model: 'fake-model', loras: [{ name: 'dark' }] });

    const text = messageOf(llm, 1);
    expect(text.startsWith('<loras>\n1. Darkbrush')).toBe(true);
    expect(text).toContain('</loras>\nWrite the prompt for this picture.');
    expect(systemOf(llm)).toContain('come from the picture alone');
    expect(result.positive).toBe('darkbrush style, A red fox in snow.');
  });

  it('is byte-identical to the old request when the draft has no LoRAs, no model, or no source', async () => {
    const plain = makeFakeLlm({ reply: REPLY });
    await makeCorrectPrompt({ llm: plain, settings })({ positive: 'a fox', instruction: 'x' });

    const cases: [Parameters<CorrectPrompt>[0], LoraBriefSource | undefined][] = [
      [{ positive: 'a fox', instruction: 'x', model: 'fake-model', loras: [] }, source],
      [{ positive: 'a fox', instruction: 'x', model: 'fake-model' }, source],
      [
        { positive: 'a fox', instruction: 'x', model: 'fake-model', loras: [{ name: 'dark' }] },
        undefined,
      ],
    ];
    for (const [input, briefs] of cases) {
      const llm = makeFakeLlm({ reply: REPLY });
      const correct = makeCorrectPrompt({
        llm,
        settings,
        ...(briefs === undefined ? {} : { briefs }),
      });
      const result = await correct(input);
      expect(llm.chats).toEqual(plain.chats);
      expect(result.positive).toBe('A red fox in snow.');
    }
  });

  it('a source that finds nothing leaves the request and the answer untouched', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const result = await makeCorrectPrompt({ llm, settings, briefs: () => Promise.resolve([]) })({
      positive: 'a fox',
      model: 'fake-model',
      loras: [{ name: 'gone' }],
    });
    expect(systemOf(llm)).not.toContain('THE LORAS');
    expect(result.positive).toBe('A red fox in snow.');
  });
});
