import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { startFakeOpenAi } from './testing/fake-openai-server.ts';
import {
  baseDir,
  filledList,
  INK,
  INK_NAME,
  QWEN,
  startHub,
  stateNames,
  useHubWorld,
} from './testing/hub-world.ts';
import { waitFor } from '@onart/contracts/testing';

import type { FakeOpenAi } from './testing/fake-openai-server.ts';

useHubWorld();

const fakes: FakeOpenAi[] = [];
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
});

const LONG = 'A red fox stands in deep snow at dawn. '.repeat(12).trim();
const ANSWER = JSON.stringify({ positive: LONG, note: 'Написав промт: лис.' });

/** The hub studio with its LLM section pointing at a fake OpenAI server, and the ink LoRA downloaded. */
const studioWithInk = async () => {
  const fake = await startFakeOpenAi({ answer: ANSWER, models: ['m'] });
  fakes.push(fake);
  mkdirSync(join(baseDir(), 'data'), { recursive: true });
  writeFileSync(
    join(baseDir(), 'data', 'config.json'),
    JSON.stringify({ llm: { baseUrl: fake.baseUrl, model: 'm' } }),
  );
  const h = await startHub();
  await filledList(h);
  await h.client.loras.download({ model: QWEN, ...INK });
  await waitFor(() => stateNames(h.downloads(), INK.repo).includes('downloaded'), 'the download');
  return { h, fake };
};

const userMessage = (fake: FakeOpenAi): string => {
  const body = fake.requests.find((request) => request.url.endsWith('/chat/completions'))?.body as
    { messages: { role: string; content: unknown }[] } | undefined;
  return JSON.stringify(body?.messages[1]?.content ?? '');
};

describe('the prompt helper and the active LoRAs', () => {
  it('a downloaded LoRA reaches the model: its trigger words and README notes, and the answer keeps the trigger', async () => {
    const { h, fake } = await studioWithInk();

    const result = await h.client.prompt.correct({
      positive: '',
      instruction: 'a fox',
      model: QWEN,
      loras: [{ name: INK_NAME, strength: 0.9 }],
    });

    const sent = userMessage(fake);
    expect(sent).toContain('<loras>\\n1. qwen-ink\\nTrigger words: inkwash\\nNotes: ');
    expect(sent).toContain('wash style');
    // the answer lacked the trigger word: code put it in front
    expect(result.positive).toBe(`inkwash, ${LONG}`);
    const system = (
      fake.requests.find((request) => request.method === 'POST')?.body as {
        messages: { role: string; content: string }[];
      }
    ).messages[0]?.content;
    expect(system).toContain('THE LORAS');
  });
});
