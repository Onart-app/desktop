import { describe, expect, it } from 'vitest';

import { fakeLlmSettings, makeFakeLlm } from '../testing/index.ts';
import { makeCorrectPrompt, makeDescribePrompt } from './prompt-use-cases.ts';

import type { PromptSampling } from '@onart/contracts';

const ANSWER = '<positive>a red fox in snow</positive><negative>blur, watermark</negative>';

/** A settings source that answers as the runtime does: the call's temperature over the settings', and the asks it saw. */
const source = (temperature = 0.7) => {
  const asked: (PromptSampling | undefined)[] = [];
  return {
    asked,
    settings: (call?: PromptSampling) => {
      asked.push(call);
      return Promise.resolve(
        fakeLlmSettings({ model: 'onart-llm', temperature: call?.temperature ?? temperature }),
      );
    },
  };
};

describe('a call’s own sampling', () => {
  it('reaches the settings source and the chat request for that call alone; the next call carries none', async () => {
    const llm = makeFakeLlm({ reply: ANSWER });
    const { asked, settings } = source();
    const correct = makeCorrectPrompt({ llm, settings });

    await correct({ positive: '', instruction: 'a fox', sampling: { temperature: 1.2, topK: 64 } });
    await correct({ positive: '', instruction: 'a fox' });

    expect(asked).toEqual([{ temperature: 1.2, topK: 64 }, undefined]);
    expect(llm.chats[0]).toMatchObject({
      temperature: 1.2,
      sampling: { temperature: 1.2, topK: 64 },
    });
    expect(llm.chats[1]).toMatchObject({ temperature: 0.7 });
    expect(llm.chats[1]).not.toHaveProperty('sampling');
  });

  it('describe takes it the same way', async () => {
    const llm = makeFakeLlm({ reply: JSON.stringify({ positive: 'A red fox in snow.' }) });
    const { asked, settings } = source();
    await makeDescribePrompt({
      llm,
      settings,
      picture: () => Promise.resolve('data:image/jpeg;base64,AAAA'),
    })({ frameId: 'frm_0123456789', sampling: { temperature: 0.2, minP: 0.1 } });

    expect(asked).toEqual([{ temperature: 0.2, minP: 0.1 }]);
    expect(llm.chats[0]).toMatchObject({ temperature: 0.2, sampling: { minP: 0.1 } });
  });
});
