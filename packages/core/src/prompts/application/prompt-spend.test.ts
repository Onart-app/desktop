import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { fakeLlmSettings, makeFakeLlm } from '../testing/index.ts';
import { makeCorrectPrompt } from './prompt-use-cases.ts';

import type { AssistantCall, AssistantSpend } from '../../spend/index.ts';
import type { LlmSettings } from './ports.ts';

const ANSWER = '<positive>a red fox in snow</positive><negative>blur</negative>';

/** The assistant's spend with a limit and what is spent; every call written to it lands in `recorded`. */
const spendOf = (limit: number | undefined, spent: number) => {
  const recorded: AssistantCall[] = [];
  const spend: AssistantSpend = {
    limit: () => limit,
    spent: () => spent,
    record: (call) => {
      recorded.push(call);
    },
  };
  return { spend, recorded };
};

const run = (
  llm: ReturnType<typeof makeFakeLlm>,
  spend: AssistantSpend,
  settings: Partial<LlmSettings> = { external: true },
) =>
  makeCorrectPrompt({
    llm,
    settings: () =>
      Promise.resolve(
        fakeLlmSettings({
          baseUrl: 'https://openrouter.ai/api/v1',
          model: 'some/model',
          ...settings,
        }),
      ),
    assistantSpend: spend,
  })({ positive: '', instruction: 'a fox' });

describe('the assistant on a priced external server', () => {
  it('refuses the call at the limit, before anything is sent', async () => {
    const llm = makeFakeLlm({ reply: ANSWER });
    const { spend } = spendOf(2, 2);

    const refused: unknown = await run(llm, spend).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(AppError);
    expect(refused).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'spend-limit', left: 0 },
    });
    expect(llm.chats).toEqual([]);
  });

  it('records the cost an answer reports as one entry, and none when it reports none', async () => {
    const priced = spendOf(5, 1);
    await run(makeFakeLlm({ reply: ANSWER, usage: { cost: 0.0042, id: 'gen-1' } }), priced.spend);
    const free = spendOf(5, 1);
    await run(makeFakeLlm({ reply: ANSWER, usage: { id: 'gen-2' } }), free.spend);

    expect(priced.recorded).toEqual([
      {
        provider: 'openrouter.ai',
        model: 'some/model',
        endpoint: 'https://openrouter.ai/api/v1',
        requestId: 'gen-1',
        amount: 0.0042,
      },
    ]);
    expect(free.recorded).toEqual([]);
  });

  it('judges nothing for the studio’s own server', async () => {
    const llm = makeFakeLlm({ reply: ANSWER, usage: { cost: 1 } });
    const { spend, recorded } = spendOf(1, 9);

    await run(llm, spend, {});

    expect(llm.chats).toHaveLength(1);
    expect(recorded).toEqual([]);
  });
});
