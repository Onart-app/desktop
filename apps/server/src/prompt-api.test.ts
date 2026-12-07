import { LlmModelsSchema, PromptCorrectionSchema } from '@onart/contracts';
import { safe } from '@orpc/client';
import { describe, expect, it } from 'vitest';

import { startFakeOpenAi } from './testing/fake-openai-server.ts';
import { systemOf, usePromptStudio } from './testing/prompt-studio.ts';

import type { FakeOpenAi } from './testing/fake-openai-server.ts';

const { start, fakes } = usePromptStudio();

const ANSWER = '<positive>A red fox in fresh snow at dawn.</positive><negative>blur</negative>';

describe('prompt.correct', () => {
  it('edits both prompts: sends the tagged inputs and the system prompt to the configured model and returns both', async () => {
    const { fake, client } = await start(
      { answer: ANSWER, models: ['qwen3.5-9b'] },
      { model: 'qwen3.5-9b', apiKey: 'sk-local', temperature: 0.7 },
    );

    // an external server gets a knob only when it reported it: llama.cpp's `/props` reports the temperature
    fake.props = { temperature: 0.8 };
    const result = await client.prompt.correct({
      positive: 'a fox',
      negative: 'blur, watermark',
      instruction: 'snowy dawn',
      model: 'qwen-image-2.1',
    });

    expect(PromptCorrectionSchema.parse(result)).toEqual({
      positive: 'A red fox in fresh snow at dawn.',
      negative: 'blur',
    });
    const [chat] = fake.requests.filter((request) => request.method === 'POST');
    expect(chat?.url).toBe('/v1/chat/completions');
    expect(chat?.authorization).toBe('Bearer sk-local');
    const body = chat?.body as {
      model: string;
      temperature: number;
      messages: { role: string; content: string }[];
    };
    expect(body.model).toBe('qwen3.5-9b');
    expect(body.temperature).toBe(0.7);
    expect(body.messages.map((message) => message.role)).toEqual(['system', 'user']);
    expect(body.messages[0]?.content).toContain('MODEL. The prompt is for a text-to-image model.');
    expect(body.messages[1]?.content).toBe(
      '<positive>a fox</positive>\n<negative>blur, watermark</negative>\n<instruction>snowy dawn</instruction>\nAnswer with the JSON object only.',
    );
    // the answer's shape goes as the standard structured-output field
    expect((chat?.body as { response_format?: unknown }).response_format).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'answer',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            positive: { type: 'string', minLength: 1, maxLength: 3200 },
            negative: { type: 'string', maxLength: 600 },
            note: { type: 'string', maxLength: 200 },
          },
          required: ['positive', 'negative', 'note'],
          additionalProperties: false,
        },
      },
    });
  });

  it('uses the model, the server and the key set through settings.set from the next call on, with no restart', async () => {
    const { fake, client } = await start(
      { answer: ANSWER, models: ['model-a', 'model-b'] },
      { model: 'model-a' },
    );
    const sent = (from: FakeOpenAi): { model: string; auth: string | undefined }[] =>
      from.requests
        .filter((request) => request.method === 'POST')
        .map((request) => ({
          model: (request.body as { model: string }).model,
          auth: request.authorization,
        }));

    await client.prompt.correct({ positive: 'a fox' });
    await client.settings.set({ llm: { model: 'model-b' } });
    await client.prompt.correct({ positive: 'a fox' });
    expect(sent(fake)).toEqual([
      { model: 'model-a', auth: undefined },
      { model: 'model-b', auth: undefined },
    ]);

    // a second server and a key: the next call goes there, with the key
    const other = await startFakeOpenAi({ answer: ANSWER, models: ['model-c'] });
    fakes.push(other);
    await client.settings.set({
      llm: { baseUrl: other.baseUrl, model: 'model-c', apiKey: 'sk-new' },
    });
    await client.prompt.correct({ positive: 'a fox' });
    expect(sent(fake)).toHaveLength(2);
    expect(sent(other)).toEqual([{ model: 'model-c', auth: 'Bearer sk-new' }]);
  });
});

describe('llm.models', () => {
  it('lists the ids the configured server lists', async () => {
    const { client } = await start({ models: ['qwen3.5-9b', 'llama3'] });
    expect(LlmModelsSchema.parse(await client.llm.models())).toEqual(['qwen3.5-9b', 'llama3']);
  });

  it('answers LLM_BAD_OUTPUT (502) for a reply with no tagged blocks and LLM_UNAVAILABLE (503) for a server that is down', async () => {
    const { fake, client } = await start(
      { answer: 'Sure, here is a nicer prompt.' },
      { model: 'm' },
    );
    const { error } = await safe(client.prompt.correct({ positive: 'a fox' }));
    expect(error).toMatchObject({ code: 'LLM_BAD_OUTPUT', status: 502 });

    await fake.close();
    expect((await safe(client.prompt.correct({ positive: 'a fox' }))).error).toMatchObject({
      code: 'LLM_UNAVAILABLE',
      status: 503,
    });
    expect((await safe(client.llm.models())).error).toMatchObject({
      code: 'LLM_UNAVAILABLE',
      status: 503,
    });
  });
});

describe('the assistant writes for the model the call names', () => {
  it('the model line names the model the call writes for, and the text between the head and the tail is the same for every model', async () => {
    const { fake, client } = await start({ answer: ANSWER, models: ['m'] }, { model: 'm' });
    await client.prompt.correct({ positive: 'a fox', model: 'qwen-image-2.1', language: 'uk' });
    await client.prompt.correct({ positive: 'a fox', model: 'stub', language: 'uk' });
    await client.prompt.correct({ positive: 'a fox', language: 'uk' });
    const [qwen, none] = [systemOf(fake, 0), systemOf(fake, 2)];
    expect(qwen.split('\n')[0]).not.toBe(none.split('\n')[0]);
    const { edit } = (await client.settings.prompts()).texts;
    expect(qwen).toContain(edit.text);
    expect(none).toContain(edit.text);
  });
});

describe('the assistant texts (settings.prompts)', () => {
  it('a text set through settings.set runs from the next call with no restart, sits in the middle between the studio’s head and tail, and a reset brings the shipped one back', async () => {
    const { fake, client } = await start({ answer: ANSWER, models: ['m'] }, { model: 'm' });
    const shipped = (await client.settings.prompts()).texts;
    expect([shipped.create, shipped.edit, shipped.remove].map((view) => view.source)).toEqual([
      'shipped',
      'shipped',
      'shipped',
    ]);

    await client.prompt.correct({ positive: 'a fox', language: 'uk' });
    const saved = await client.settings.set({
      prompts: { profiles: { standard: { edit: '  Write like a poet.\r\n' } } },
    });
    expect(saved.prompts).toEqual({ profiles: { standard: { edit: 'Write like a poet.' } } });
    expect((await client.settings.prompts()).texts).toMatchObject({
      edit: { text: 'Write like a poet.', source: 'departure' },
      create: { source: 'shipped' },
    });
    await client.prompt.correct({ positive: 'a fox', language: 'uk' });
    const [before, after] = [systemOf(fake, 0), systemOf(fake, 1)];
    expect(before).toContain(shipped.edit.text);
    expect(after).toContain('\n\nWrite like a poet.\n\n');
    expect(after).not.toContain(shipped.edit.text);
    // what the studio adds, before and after, is still there
    expect(after.startsWith('MODEL.')).toBe(true);
    expect(after).toContain('Answer with one JSON object');

    const reset = await client.settings.set({ prompts: { profiles: { standard: { edit: '' } } } });
    expect(reset.prompts).toEqual({});
    expect((await client.settings.prompts()).texts.edit).toEqual(shipped.edit);
    await client.prompt.correct({ positive: 'a fox', language: 'uk' });
    expect(systemOf(fake, 2)).toBe(before);
  });

  it('a text equal to the shipped one is not stored, and a text past the limit is refused', async () => {
    const { client } = await start({ answer: ANSWER });
    const { edit } = (await client.settings.prompts()).texts;
    const same = await client.settings.set({
      prompts: { profiles: { standard: { edit: edit.text } } },
    });
    expect(same.prompts).toEqual({});
    expect(
      (
        await safe(
          client.settings.set({
            prompts: { profiles: { standard: { edit: 'x'.repeat(20_001) } } },
          }),
        )
      ).error,
    ).toBeDefined();
  });
});
