import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS, QUESTION_CHANNEL, buildBridge } from './bridge.ts';
import { studioOrigin } from './guards.ts';
import { registerBridgeHandlers } from './ipc.ts';
import { fakeShell } from './testing/fakes.ts';
import { fakeIpc } from './testing/fakes-preload.ts';

const PAGE = `${studioOrigin(9240)}/app/`;

describe('the page’s side of the shell’s questions (the preload bridge)', () => {
  it('says the page can ask when it starts listening, hands over only whole questions, and answers by id', async () => {
    const sent: unknown[][] = [];
    const ipc = {
      ...fakeIpc(),
      invoke: (channel: string, ...args: unknown[]) => {
        sent.push([channel, ...args]);
        return Promise.resolve({ ok: true });
      },
    };
    const bridge = buildBridge(ipc);
    const heard: unknown[] = [];
    const stop = bridge.onQuestion((question) => {
      heard.push(question);
    });
    expect(sent).toEqual([[BRIDGE_CHANNELS.questionsReady]]);

    ipc.push(QUESTION_CHANNEL, null);
    ipc.push(QUESTION_CHANNEL, { id: 'x', message: 'm', confirmLabel: 'a', cancelLabel: 'b' });
    ipc.push(QUESTION_CHANNEL, {
      id: 3,
      message: 'Stop?',
      confirmLabel: 'Yes',
      cancelLabel: 'No',
      extra: 1,
    });
    expect(heard).toEqual([{ id: 3, message: 'Stop?', confirmLabel: 'Yes', cancelLabel: 'No' }]);

    await bridge.answerQuestion(3, true);
    expect(sent.at(-1)).toEqual([BRIDGE_CHANNELS.answerQuestion, 3, true]);
    stop();
    expect(ipc.count(QUESTION_CHANNEL)).toBe(0);
  });
});

describe('the main process’s side of the shell’s questions (registerBridgeHandlers)', () => {
  it('hears the page about a question only from the studio page, and only whole answers', async () => {
    const fake = fakeShell();
    const heard: string[] = [];
    registerBridgeHandlers(fake.ports, () => studioOrigin(9240), undefined, {
      questions: {
        questionsReady: () => {
          heard.push('ready');
        },
        answerQuestion: (id, yes) => {
          heard.push(`answer:${String(id)}:${String(yes)}`);
        },
      },
    });
    const { ipc } = fake;
    expect(await ipc.invoke(BRIDGE_CHANNELS.questionsReady, PAGE)).toEqual({ ok: true });
    expect(await ipc.invoke(BRIDGE_CHANNELS.answerQuestion, PAGE, 4, true)).toEqual({ ok: true });
    expect(await ipc.invoke(BRIDGE_CHANNELS.answerQuestion, PAGE, '4', 'yes')).toEqual({
      ok: false,
      reason: 'invalid',
    });
    for (const sender of ['https://evil.example/', 'about:blank', undefined]) {
      expect(await ipc.invoke(BRIDGE_CHANNELS.questionsReady, sender)).toEqual({
        ok: false,
        reason: 'forbidden',
      });
      expect(await ipc.invoke(BRIDGE_CHANNELS.answerQuestion, sender, 4, true)).toEqual({
        ok: false,
        reason: 'forbidden',
      });
    }
    expect(heard).toEqual(['ready', 'answer:4:true']);
  });
});
