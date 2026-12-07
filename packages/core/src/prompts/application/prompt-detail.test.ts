import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { fakeLlmSettings, makeFakeLlm, messageText } from '../testing/index.ts';
import { makeDetailPrompts } from './prompt-use-cases.ts';

import type { DetailBox } from '@onart/contracts';
import type { LlmMessage } from '../domain/messages.ts';

const FRAME = 'frm_0123456789' as const;
const MASK = 'ast_0000000002' as const;

const box = (x: number): DetailBox => ({
  x: x - 64,
  y: 0,
  width: 200,
  height: 200,
  bounds: { x, y: 10, width: 72, height: 80 },
});
const BOXES = [box(100), box(400), box(700)];

/** The use case over three areas; `crops` collects the rectangle each picture was asked for. */
const run = (
  llm: ReturnType<typeof makeFakeLlm>,
  crops: unknown[] = [],
  extra: Partial<Parameters<typeof makeDetailPrompts>[0]> = {},
) =>
  makeDetailPrompts({
    ...extra,
    llm,
    settings: () => Promise.resolve(fakeLlmSettings({ model: 'm' })),
    areas: () => Promise.resolve(BOXES),
    picture: (_ref, _signal, _area, crop) => {
      crops.push(crop);
      return Promise.resolve(`data:image/jpeg;base64,${String(crops.length)}`);
    },
  });

const messageAt = (chat: { messages: readonly LlmMessage[] }, at: number): LlmMessage =>
  chat.messages[at] ?? { role: 'user', content: '' };

/** The picture URLs of a call's user message. */
const urlsOf = (chat: { messages: readonly LlmMessage[] }): string[] => {
  const { content } = messageAt(chat, 1);
  return typeof content === 'string'
    ? []
    : content.flatMap((part) => (part.type === 'image_url' ? [part.image_url.url] : []));
};

describe('makeDetailPrompts', () => {
  it('asks the helper once for each area, each call with that area’s crop alone and the brief, and answers each area by its own bounds', async () => {
    let written = 0;
    const llm = makeFakeLlm({
      reply: () => JSON.stringify({ positive: `prompt ${String((written += 1))}`, note: 'ok' }),
    });
    const crops: unknown[] = [];

    const result = await run(llm, crops)({ frameId: FRAME, mask: MASK, instruction: 'fix cars' });

    // each crop is the grown box the redraw sees; each answer still names its area by the area's own bounds
    expect(crops).toEqual(BOXES.map(({ x, y, width, height }) => ({ x, y, width, height })));
    expect(result).toEqual({
      areas: BOXES.map((one, at) => ({ bounds: one.bounds, positive: `prompt ${String(at + 1)}` })),
      note: 'ok',
    });
    expect(llm.chats.map(urlsOf)).toEqual([
      ['data:image/jpeg;base64,1'],
      ['data:image/jpeg;base64,2'],
      ['data:image/jpeg;base64,3'],
    ]);
    for (const chat of llm.chats) {
      expect(messageText(messageAt(chat, 0))).toContain('DESCRIBE THE CROP');
      expect(messageText(messageAt(chat, 1))).toContain('<instruction>fix cars</instruction>');
    }
  });

  it('sends no LoRA block and adds no trigger word to an area’s prompt', async () => {
    const llm = makeFakeLlm({ reply: JSON.stringify({ positive: 'A silver car.' }) });
    const briefs = () => Promise.resolve([{ label: 'Face', triggerWords: ['zxface'] }]);

    const result = await run(llm, [], { briefs })({
      frameId: FRAME,
      mask: MASK,
      model: 'fake-model',
      loras: [{ name: 'face' }],
    });

    expect(result.areas.map((area) => area.positive)).toEqual(Array(3).fill('A silver car.'));
    expect(llm.chats.map((chat) => messageText(messageAt(chat, 1))).join()).not.toContain(
      '<loras>',
    );
  });

  it('sends no instruction block without a brief, and returns no half answer when a call fails', async () => {
    const llm = makeFakeLlm({ reply: JSON.stringify({ positive: 'A car.' }) });
    await run(llm)({ frameId: FRAME, mask: MASK });
    expect(llm.chats.map((chat) => messageText(messageAt(chat, 1))).join()).not.toContain(
      '<instruction>',
    );

    const blind = makeFakeLlm({ fail: new AppError('LLM_NO_VISION', 'no projector') });
    await expect(run(blind)({ frameId: FRAME, mask: MASK })).rejects.toMatchObject({
      code: 'LLM_NO_VISION',
    });
  });
});
