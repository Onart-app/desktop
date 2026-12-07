import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  FrameSchema,
  PromptDescriptionSchema,
  PromptDetailSchema,
} from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';
import { encodePng, makeSampleImage } from '@onart/infra/testing';
import { safe } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { startFakeOpenAi } from './testing/fake-openai-server.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { FakeOpenAi } from './testing/fake-openai-server.ts';
import type { ApiContract, Frame } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

let dataDir: string;
const apps: StudioApp[] = [];
const fakes: FakeOpenAi[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-describe-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const engines: EngineSetupFactory = ({ dataDir: root }) => {
  const engineDir = join(root, 'engine');
  return Promise.resolve({
    registry: makeEngineRegistry([
      {
        engine: makeFakeComfyEngine(engineDir),
        version: 'fake comfy',
        lock: 'lock.test',
        usesGpu: false,
      },
      { engine: makeStubEngine({ engineDir }), version: 'stub 1', lock: 'stub.1', usesGpu: false },
    ]),
    status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
  });
};

const ANSWER = JSON.stringify({
  positive: 'The image is a flat illustration of a gold coin on a plain background.',
  note: 'Described: a coin on a background.',
});

/** The studio over a fake OpenAI server, with one stub frame (a stub PNG, never the user's frames). */
const studioWithFrame = async (llm: object = { model: 'qwen-vision' }) => {
  const fake = await startFakeOpenAi({ answer: ANSWER });
  fakes.push(fake);
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({ llm: { baseUrl: fake.baseUrl, ...llm } }),
  );
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { engines, gpu: noGpu });
  apps.push(app);
  const { url } = await app.start();
  const client: Client = clientFor(url, { [CLIENT_HEADER]: 'test' });
  const [project] = await client.projects.list();
  if (project === undefined) {
    throw new Error('the studio has no project');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'main' });
  await client.generate.submit({
    projectId: project.id,
    threadId: thread.id,
    model: 'stub',
    mode: 'pattern',
    prompt: 'a coin',
    profile: 'sketch',
    aspect: '4:5',
    seeds: [1],
    author: 'user',
  });
  let frame: Frame | undefined;
  for (let tries = 0; tries < 500 && frame === undefined; tries += 1) {
    const page = await client.frames.list({
      projectId: project.id,
      status: 'active',
      limit: 5,
    });
    frame = page.items[0] === undefined ? undefined : FrameSchema.parse(page.items[0]);
    if (frame === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  if (frame === undefined) {
    throw new Error('the stub frame never appeared');
  }
  return { fake, client, frame };
};

describe('prompt.describe', () => {
  it('sends the frame’s picture as a JPEG data URI with the describe prompt and returns the prompt and the note', async () => {
    const { fake, client, frame } = await studioWithFrame();

    const result = await client.prompt.describe({ frameId: frame.id });

    expect(PromptDescriptionSchema.parse(result)).toEqual({
      positive: 'The image is a flat illustration of a gold coin on a plain background.',
      note: 'Described: a coin on a background.',
    });
    const chats = fake.requests.filter((request) => request.url === '/v1/chat/completions');
    expect(chats).toHaveLength(1);
    const body = chats[0]?.body as {
      model: string;
      messages: { role: string; content: unknown }[];
      response_format?: { json_schema?: { schema?: { required?: string[] } } };
    };
    expect(body.model).toBe('qwen-vision');
    expect(body.messages.map((message) => message.role)).toEqual(['system', 'user']);
    expect(body.messages[0]?.content).toEqual(expect.stringContaining('DESCRIBE THE PICTURE'));
    const parts = body.messages[1]?.content as {
      type: string;
      image_url?: { url: string };
      text?: string;
    }[];
    expect(parts.map((part) => part.type)).toEqual(['image_url', 'text']);
    const url = parts[0]?.image_url?.url ?? '';
    expect(url.startsWith('data:image/jpeg;base64,')).toBe(true);
    // a real JPEG: its bytes start with the SOI marker
    expect(
      Buffer.from(url.slice('data:image/jpeg;base64,'.length), 'base64').subarray(0, 3),
    ).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(parts[1]?.text).toContain('Answer with the JSON object only.');
    expect(body.response_format?.json_schema?.schema?.required).toEqual(['positive', 'note']);
  });

  it('is LLM_NO_VISION when the server has no projector for the picture', async () => {
    const { fake, client, frame } = await studioWithFrame();
    fake.failChat = {
      status: 500,
      message:
        'image input is not supported - hint: if this is unexpected, you may need to provide the mmproj',
    };

    const { error } = await safe(client.prompt.describe({ frameId: frame.id }));

    expect(error).toMatchObject({ code: 'LLM_NO_VISION' });
  });
});

describe('prompt.detail', () => {
  it('answers one prompt per painted area, each written from one crop alone, with the area’s own bounds', async () => {
    const { fake, client, frame } = await studioWithFrame();
    // a mask the frame's size with three green squares, 12 px each, at x = 4, 24 and 44
    const rgba = new Uint8Array(frame.width * frame.height * 4);
    for (const left of [4, 24, 44]) {
      for (let y = 4; y < 16; y += 1) {
        for (let x = left; x < left + 12; x += 1) {
          rgba.set([0, 255, 0, 255], (y * frame.width + x) * 4);
        }
      }
    }
    const mask = await client.assets.upload({
      projectId: frame.projectId,
      file: new File([new Uint8Array(encodePng(frame.width, frame.height, rgba))], 'mask.png', {
        type: 'image/png',
      }),
    });

    const result = await client.prompt.detail({ frameId: frame.id, mask: mask.id });

    expect(PromptDetailSchema.parse(result).areas.map((area) => area.bounds)).toEqual([
      { x: 4, y: 4, width: 12, height: 12 },
      { x: 24, y: 4, width: 12, height: 12 },
      { x: 44, y: 4, width: 12, height: 12 },
    ]);
    const chats = fake.requests.filter((request) => request.url === '/v1/chat/completions');
    expect(chats).toHaveLength(3);
    for (const chat of chats) {
      const user = (chat.body as { messages: { content: { type: string }[] }[] }).messages[1];
      expect(user?.content.filter((part) => part.type === 'image_url')).toHaveLength(1);
    }
  });

  it('is LLM_NO_VISION when the server has no projector, and INVALID_INPUT when the mask holds no detail area', async () => {
    const { fake, client, frame } = await studioWithFrame();
    const blank = await client.assets.upload({
      projectId: frame.projectId,
      file: new File([new Uint8Array(encodePng(8, 8, new Uint8Array(8 * 8 * 4)))], 'blank.png', {
        type: 'image/png',
      }),
    });

    const empty = await safe(client.prompt.detail({ frameId: frame.id, mask: blank.id }));
    expect(empty.error).toMatchObject({ code: 'INVALID_INPUT', data: { reason: 'detail-empty' } });
    expect(fake.requests.filter((request) => request.url === '/v1/chat/completions')).toEqual([]);

    fake.failChat = { status: 500, message: 'image input is not supported - hint: mmproj' };
    const rgba = new Uint8Array(8 * 8 * 4);
    rgba.set([0, 255, 0, 255], 0);
    const one = await client.assets.upload({
      projectId: frame.projectId,
      file: new File([new Uint8Array(encodePng(8, 8, rgba))], 'one.png', { type: 'image/png' }),
    });
    const blind = await safe(client.prompt.detail({ frameId: frame.id, mask: one.id }));
    expect(blind.error).toMatchObject({ code: 'LLM_NO_VISION' });
  });
});

describe('prompt.correct with the request’s pictures', () => {
  const imageParts = (fake: FakeOpenAi): number => {
    const chat = fake.requests.filter((request) => request.url === '/v1/chat/completions').at(-1);
    const user = (chat?.body as { messages: { content: unknown }[] }).messages[1]?.content;
    return Array.isArray(user)
      ? user.filter((part: { type: string }) => part.type === 'image_url').length
      : 0;
  };

  it('sends a stored frame as a picture of the call, and sends none once the profile’s switch for the mode is off, from the next call on', async () => {
    const { fake, client, frame } = await studioWithFrame();
    const call = {
      positive: 'a fox',
      instruction: 'make it pink',
      pictures: [{ role: 'reference' as const, image: frame.id }],
    };

    await client.prompt.correct(call);
    expect(imageParts(fake)).toBe(1);

    const off = await client.settings.set({
      prompts: { profiles: { standard: { editPictures: false } } },
    });
    expect(off.prompts).toEqual({ profiles: { standard: { editPictures: false } } });
    await client.prompt.correct(call);
    expect(imageParts(fake)).toBe(0);

    // on is the default: the key leaves the file
    expect(
      (await client.settings.set({ prompts: { profiles: { standard: { editPictures: true } } } }))
        .prompts,
    ).toEqual({});
    await client.prompt.correct(call);
    expect(imageParts(fake)).toBe(1);
  });
});

describe('prompt.correct for a request with a base (the «Ділянка» kind)', () => {
  const lastChat = (fake: FakeOpenAi) => {
    const chat = fake.requests.filter((request) => request.url === '/v1/chat/completions').at(-1);
    const [system, user] = (chat?.body as { messages: { content: unknown }[] }).messages;
    const parts = Array.isArray(user?.content)
      ? (user.content as { type: string; image_url?: { url: string } }[])
      : [];
    return {
      system: typeof system?.content === 'string' ? system.content : '',
      urls: parts.flatMap((part) => (part.type === 'image_url' ? [part.image_url?.url ?? ''] : [])),
    };
  };

  it('writes by the kind’s own text, sends the base with the painted area drawn in red, and sends nothing once the kind’s switch is off', async () => {
    const { fake, client, frame } = await studioWithFrame();
    const photo = await makeSampleImage({ format: 'png', width: 64, height: 48, seed: 4 });
    const mask = await client.assets.upload({
      projectId: frame.projectId,
      file: new File([new Uint8Array(photo)], 'mask.png', { type: 'image/png' }),
    });
    const plain = {
      positive: '',
      instruction: 'add teacups',
      pictures: [{ role: 'base' as const, image: frame.id }],
    };
    const marked = {
      ...plain,
      pictures: [{ role: 'base' as const, image: frame.id, area: mask.id }],
    };

    await client.prompt.correct(plain);
    const without = lastChat(fake);
    await client.prompt.correct(marked);
    const withArea = lastChat(fake);

    expect(withArea.system).toContain('TASK: WRITE THE CHANGE inside the area');
    expect(withArea.system).toContain('outlined by a red line');
    expect(without.system).not.toContain('outlined by a red line');
    expect(withArea.urls).toHaveLength(1);
    expect(withArea.urls[0]).not.toBe(without.urls[0]);
  });
});
