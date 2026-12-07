import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { picturesRoom, PICTURE_TOKENS } from '../domain/pictures.ts';
import { shippedPromptText } from '../domain/system-prompt.ts';
import { fakeLlmSettings, makeFakeLlm } from '../testing/index.ts';
import { makeCorrectPrompt } from './prompt-use-cases.ts';

import type { PromptMode, PromptPicture } from '@onart/contracts';
import type { LlmSettings } from './ports.ts';

const REPLY = JSON.stringify({ positive: 'A woman in a pink dress.', note: 'Wrote the prompt.' });

const BASE = 'frm_aaaaaaaaaa' as const;
const REF = 'frm_bbbbbbbbbb' as const;
const STYLE = 'ast_cccccccccc' as const;

const PICTURES: PromptPicture[] = [
  { role: 'base', image: BASE },
  { role: 'reference', image: REF },
  { role: 'style', image: STYLE },
];

/** The image parts of a chat request's user message, as the urls the picture source gave, in order. */
const sentUrls = (llm: ReturnType<typeof makeFakeLlm>, call = 0): string[] => {
  const content = llm.chats[call]?.messages[1]?.content;
  return typeof content === 'string'
    ? []
    : (content ?? []).flatMap((part) => (part.type === 'image_url' ? [part.image_url.url] : []));
};

const systemOf = (llm: ReturnType<typeof makeFakeLlm>, call = 0): string => {
  const content = llm.chats[call]?.messages[0]?.content;
  return typeof content === 'string' ? content : '';
};

/** A helper that reads pictures as `url:<id>` and has the switches of `on` modes on; its context is `contextTokens`. */
const helper = (
  llm: ReturnType<typeof makeFakeLlm>,
  {
    on = ['create', 'edit', 'area'],
    ...settings
  }: Partial<LlmSettings> & { on?: PromptMode[] } = {},
  read: string[] = [],
) =>
  makeCorrectPrompt({
    llm,
    settings: () =>
      Promise.resolve(fakeLlmSettings({ model: 'm', contextTokens: 32_768, ...settings })),
    picture: (ref) => {
      read.push(ref);
      return Promise.resolve(`url:${ref}`);
    },
    sees: (mode) => on.includes(mode),
  });

describe('a helper call with pictures', () => {
  it('sends the request’s pictures in the order given, each named by its role, and the note says how many it saw', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const result = await helper(llm)({
      positive: '',
      instruction: 'she is in a pink dress',
      pictures: PICTURES,
    });

    expect(sentUrls(llm)).toEqual([`url:${BASE}`, `url:${REF}`, `url:${STYLE}`]);
    const system = systemOf(llm);
    expect(system).toContain('<base>');
    expect(system).toContain('<reference>');
    expect(system).toContain('<style>');
    expect(result.positive).toBe('A woman in a pink dress.');
    // the note is the model's own line; the count rides in `pictures`
    expect(result.pictures).toEqual({ seen: 3, given: 3 });
    expect(result.blind).toBeUndefined();
  });

  it('sends only as many pictures as the context leaves room for, the first ones, and says so', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const read: string[] = [];
    // a context that holds the shipped text (three characters a token), the head and the message (about 450), the answer and one
    // picture, not two
    const contextTokens =
      Math.ceil(shippedPromptText('create').length / 3) + 450 + 1_300 + PICTURE_TOKENS + 700;
    const result = await helper(
      llm,
      { contextTokens },
      read,
    )({
      positive: '',
      instruction: 'a fox',
      // a start picture keeps the call in the «Новий промт» kind, whose text the context above is sized for
      pictures: [{ role: 'start', image: BASE }, ...PICTURES.slice(1)],
    });

    expect(sentUrls(llm)).toEqual([`url:${BASE}`]);
    expect(read).toEqual([BASE]);
    expect(result.pictures).toEqual({ seen: 1, given: 3 });
  });

  it('judges the room by the context: more room, more pictures; none at the floor', () => {
    const text = 9_000;
    expect(picturesRoom({ contextTokens: 4_096, textChars: text })).toBe(0);
    const small = picturesRoom({ contextTokens: 16_384, textChars: text });
    const large = picturesRoom({ contextTokens: 65_536, textChars: text });
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(small);
  });

  it('asks again with the text alone when the helper cannot see, and the note says so; the write does not fail', async () => {
    const noVision = new AppError('LLM_NO_VISION', 'no projector');
    let asked = 0;
    const llm = makeFakeLlm({
      reply: (request) => {
        asked += 1;
        if (sentUrlsOf(request).length > 0) {
          throw noVision;
        }
        return REPLY;
      },
    });
    const result = await helper(llm)({ positive: '', instruction: 'a fox', pictures: PICTURES });

    expect(asked).toBe(2);
    expect(sentUrls(llm, 1)).toEqual([]);
    // the second call carries no picture block in its head either
    expect(systemOf(llm, 1)).not.toContain('<base>');
    expect(result.positive).toBe('A woman in a pink dress.');
    expect(result.note).toBe('Wrote the prompt.');
    expect(result.blind).toBe(true);
    expect(result.pictures).toBeUndefined();
  });

  it('sends no picture, and reads none, when the mode’s switch is off, and the call is what it was', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const read: string[] = [];
    const result = await helper(
      llm,
      { on: ['create', 'edit'] },
      read,
    )({
      positive: '',
      instruction: 'a fox',
      pictures: PICTURES,
    });

    expect(read).toEqual([]);
    expect(sentUrls(llm)).toEqual([]);
    expect(typeof llm.chats[0]?.messages[1]?.content).toBe('string');
    expect(systemOf(llm)).not.toContain('<base>');
    expect(result.note).toBe('Wrote the prompt.');
    // no sentence on the pictures, so no fact either: a client words the facts in its place
    expect(result.pictures).toBeUndefined();
    expect(result.blind).toBeUndefined();
  });

  it('asks for the note in the language the call names, and in English when it names none', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    await helper(llm)({ positive: '', instruction: 'a fox', language: 'uk' });
    await helper(llm)({ positive: '', instruction: 'a fox' });
    expect(systemOf(llm, 0)).toContain('Ukrainian');
    expect(systemOf(llm, 1)).toContain('sentence in English');
    expect(systemOf(llm, 1)).not.toContain('Ukrainian');
  });
});

describe('a request that changes a base (the «Ділянка» kind)', () => {
  const MASK = 'ast_dddddddddd' as const;
  const AREA_PICTURES: PromptPicture[] = [
    { role: 'base', image: BASE, area: MASK },
    { role: 'reference', image: REF },
  ];

  /** A helper whose picture source answers `url:<id>`, `url:<id>+<area>` with a contour, and is told what it was asked. */
  const outlining = (llm: ReturnType<typeof makeFakeLlm>, goneAreas = false) => {
    const asked: string[] = [];
    const run = makeCorrectPrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings({ model: 'm', contextTokens: 32_768 })),
      picture: (ref, _signal, area) => {
        asked.push(area === undefined ? ref : `${ref}+${area}`);
        return area !== undefined && goneAreas
          ? Promise.reject(new AppError('NOT_FOUND', 'the mask is gone'))
          : Promise.resolve(area === undefined ? `url:${ref}` : `url:${ref}+${area}`);
      },
      sees: () => true,
    });
    return { run, asked };
  };

  it('runs with the kind’s own text and sends the base with its area drawn, said so in the head', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const { run } = outlining(llm);
    await run({ positive: '', instruction: 'add teacups', pictures: AREA_PICTURES });

    const system = systemOf(llm);
    expect(system).toContain('TASK: WRITE THE CHANGE inside the area');
    expect(system).not.toContain('TASK: WRITE A NEW PROMPT');
    expect(system).toContain('outlined by a red line');
    expect(sentUrls(llm)).toEqual([`url:${BASE}+${MASK}`, `url:${REF}`]);
  });

  it('takes the kind with a base and no area too, and then draws no contour', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const { run, asked } = outlining(llm);
    await run({
      positive: '',
      instruction: 'add teacups',
      pictures: [{ role: 'base', image: BASE }],
    });

    expect(systemOf(llm)).toContain('TASK: WRITE THE CHANGE inside the area');
    expect(systemOf(llm)).not.toContain('outlined by a red line');
    expect(asked).toEqual([BASE]);
  });

  it('leaves the other kinds alone: no base, no «Ділянка»', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const { run } = outlining(llm);
    await run({
      positive: '',
      instruction: 'a fox',
      pictures: [{ role: 'reference', image: REF }],
    });

    expect(systemOf(llm)).toContain('TASK: WRITE A NEW PROMPT');
  });

  it('carries no picture when the kind’s pictures switch is off, and still takes the kind’s text', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const asked: string[] = [];
    const run = makeCorrectPrompt({
      llm,
      settings: () => Promise.resolve(fakeLlmSettings({ model: 'm', contextTokens: 32_768 })),
      picture: (ref) => {
        asked.push(ref);
        return Promise.resolve(`url:${ref}`);
      },
      sees: (mode) => mode !== 'area',
    });
    await run({ positive: '', instruction: 'add teacups', pictures: AREA_PICTURES });

    expect(asked).toEqual([]);
    expect(sentUrls(llm)).toEqual([]);
    expect(systemOf(llm)).toContain('TASK: WRITE THE CHANGE inside the area');
    expect(systemOf(llm)).not.toContain('<base>');
  });

  it('sends the plain base when the area’s file is gone, and says nothing of a contour', async () => {
    const llm = makeFakeLlm({ reply: REPLY });
    const { run, asked } = outlining(llm, true);
    await run({ positive: '', instruction: 'add teacups', pictures: AREA_PICTURES });

    expect(asked.slice(0, 2)).toEqual([`${BASE}+${MASK}`, BASE]);
    expect(sentUrls(llm)[0]).toBe(`url:${BASE}`);
    expect(systemOf(llm)).not.toContain('outlined by a red line');
  });
});

/** The image parts of a request the fake got (for a script that answers by what it was sent). */
function sentUrlsOf(request: { messages: readonly { content: unknown }[] }): string[] {
  const content = request.messages[1]?.content;
  return Array.isArray(content)
    ? content.flatMap((part: { type: string }) => (part.type === 'image_url' ? ['x'] : []))
    : [];
}
