import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeMemoryPart, STUB_PART } from '../testing/fake-memory.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { toastButton, toasts } from './environment-harness.ts';
import { click, need } from './gallery-harness.ts';
import { installMemoryHooks, openScene } from './memory-harness.ts';
import { until } from '../testing/until.ts';

installMemoryHooks();

/** The scene whose panel model's diffusion part is chosen and not in memory (a manual type), the prompt typed. */
async function openWithAbsentModel() {
  const scene = makeQueueScene();
  const { queue } = scene;
  queue.setMemory({
    parts: [
      fakeMemoryPart({
        key: STUB_PART,
        role: 'diffusion',
        name: 'Stub',
        sizeMb: 6900,
        neededBy: 1,
      }),
    ],
  });
  const one = await openScene(scene);
  await until(() => {
    expect(document.body.querySelector('[data-testid="generate"]')?.textContent).toContain(
      w().common.generate,
    );
  });
  const prompt = need(document.body, 'textarea[placeholder="Опис кадру"]') as HTMLTextAreaElement;
  prompt.value = 'yellow ice cream';
  prompt.dispatchEvent(new Event('input', { bubbles: true }));
  return { ...one, queue, prompt };
}

/** Makes `generate.submit` answer that it waits for the stub's part, with the offer the room allows. */
function submitWaits(
  queue: Awaited<ReturnType<typeof openWithAbsentModel>>['queue'],
  offer: string,
): void {
  const generate = queue.client.generate as unknown as {
    submit: (input: unknown) => Promise<object>;
  };
  const original = generate.submit.bind(generate);
  generate.submit = (input) =>
    original(input).then((result) => ({ ...result, waitingFor: { keys: [STUB_PART], offer } }));
}

/** The text of the hover hint the pointer rests on `target` brings up. */
async function hint(target: Element): Promise<string> {
  target.dispatchEvent(new Event('pointerover', { bubbles: true }));
  let text = '';
  await until(() => {
    text = document.body.querySelector('.c-tooltip')?.textContent.trim() ?? '';
    expect(text).not.toBe('');
  });
  target.dispatchEvent(new Event('pointerout', { bubbles: true }));
  return text;
}

describe('«Згенерувати» with a model that is not in memory', () => {
  /** How each case ends: the click that loads as the groups say, the window for an offer of none, a refusal for RAM that turns the toast. */
  const cases = [
    { offer: 'vram', label: w().common.toMemory, end: 'click' },
    { offer: 'none', label: 'Памʼять', end: 'window' },
    { offer: 'vram', label: w().common.toMemory, end: 'refused' },
  ] as const;

  it.each(cases)(
    'offer $offer ends by $end: one toast, the second press sends one more generate call, and the load names no place (the groups decide)',
    async ({ offer, label, end }) => {
      const { queue } = await openWithAbsentModel();
      submitWaits(queue, offer);
      const button = need(document.body, '[data-testid="generate"]');
      expect(await hint(button)).toBe(w().web.entities.memory.view.modelNotLoaded);

      click(button);
      await until(() => {
        expect(toasts().some((text) => text.includes(label))).toBe(true);
      });
      // a second press for the same model adds no toast
      click(button);
      await until(() => {
        expect(queue.gallery.calls.submit).toHaveLength(2);
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(toasts().filter((text) => text.includes(label))).toHaveLength(1);

      if (end === 'refused') {
        const memory = queue.client.memory as unknown as {
          load: (input: unknown) => Promise<object>;
        };
        memory.load = (input) => {
          queue.calls.load.push(input as never);
          return Promise.resolve({
            started: [],
            refused: [
              {
                key: STUB_PART,
                code: 'NO_ROOM',
                message: 'no room',
                room: { needMb: 1, freeMb: 0, holders: [], canOffload: false, note: 'no-ram' },
              },
            ],
          });
        };
      }
      click(toastButton(label));
      if (end === 'window') {
        await until(() => {
          expect(document.body.querySelector('[data-testid="memory-popover"]')).not.toBeNull();
        });
        expect(queue.calls.load).toEqual([]);
        return;
      }
      await until(() => {
        expect(queue.calls.load[0]).toEqual({ targets: [{ part: STUB_PART }] });
      });
      if (end === 'refused') {
        // the same toast turns into the lack of RAM, with the window as its button
        await until(() => {
          expect(toasts().some((text) => text.includes(w().web.entities.memory.noRam))).toBe(true);
        });
        click(toastButton(w().web.entities.memory.noRam));
        await until(() => {
          expect(document.body.querySelector('[data-testid="memory-popover"]')).not.toBeNull();
        });
        expect(queue.calls.load).toHaveLength(1);
      }
    },
  );
});

describe('✦ with the helper not in memory', () => {
  it('toasts «Асистент не завантажений у памʼять», and its button loads the helper and sends the same call again, once', async () => {
    const { queue, prompt } = await openWithAbsentModel();
    const calls: string[] = [];
    (queue.client as unknown as Record<string, unknown>).prompt = {
      correct: (input: { positive: string }) => {
        calls.push(input.positive);
        return calls.length === 1
          ? Promise.reject(
              Object.assign(new Error('English'), {
                code: 'LLM_UNAVAILABLE',
                data: { reason: 'not-loaded' },
              }),
            )
          : Promise.resolve({ positive: 'yellow ice cream, light' });
      },
    };
    prompt.focus();
    click(need(document.body, '[data-testid="idea-write"]'));
    await until(() => {
      expect(
        toasts().some((text) => text.includes(w().web.entities.memory.view.helperNotLoaded)),
      ).toBe(true);
    });
    // the load answers late: the same call goes out only after the answer (a lane that has not seen the load would refuse it again)
    let answer: () => void = () => undefined;
    const memory = queue.client.memory as unknown as { load: (input: unknown) => Promise<object> };
    memory.load = (input) => {
      queue.calls.load.push(input as never);
      return new Promise((resolve) => {
        answer = () => {
          resolve({ started: ['llm'], refused: [] });
        };
      });
    };
    click(toastButton(w().web.entities.memory.view.helperNotLoaded));
    await until(() => {
      expect(queue.calls.load).toHaveLength(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls).toHaveLength(1);
    answer();
    await until(() => {
      expect(calls).toHaveLength(2);
    });
    expect(queue.calls.load).toEqual([{ targets: [{ llm: true }] }]);
    expect(calls[1]).toBe(calls[0]);
    await until(() => {
      expect(prompt.value).toBe('yellow ice cream, light');
    });
  });
});

/** Makes `memory.load` answer that the lane took the part, and nothing else: the reading changes only when the test says so. */
function loadOnlyAnswers(queue: Awaited<ReturnType<typeof openWithAbsentModel>>['queue']): void {
  const memory = queue.client.memory as unknown as { load: (input: unknown) => Promise<object> };
  memory.load = (input) => {
    queue.calls.load.push(input as never);
    return Promise.resolve({ started: [STUB_PART], refused: [] });
  };
}

describe('an offer toast and the parts it is about', () => {
  it('goes when its parts have left the memory status (the waiting frames were cancelled and the model switched)', async () => {
    const { queue } = await openWithAbsentModel();
    submitWaits(queue, 'vram');
    click(need(document.body, '[data-testid="generate"]'));
    await until(() => {
      expect(toasts().some((text) => text.includes(w().common.toMemory))).toBe(true);
    });
    queue.setMemory({ parts: [] });
    await until(() => {
      expect(toasts().some((text) => text.includes(w().common.toMemory))).toBe(false);
    });
  });

  it('turns a load that failed after the press into a toast with the cause and «Спробувати знову»', async () => {
    const { queue } = await openWithAbsentModel();
    submitWaits(queue, 'vram');
    loadOnlyAnswers(queue);
    click(need(document.body, '[data-testid="generate"]'));
    await until(() => {
      expect(toasts().some((text) => text.includes(w().common.toMemory))).toBe(true);
    });
    click(toastButton(w().common.toMemory));
    await until(() => {
      expect(queue.calls.load).toHaveLength(1);
    });
    const part = fakeMemoryPart({ key: STUB_PART, role: 'diffusion', name: 'Stub', neededBy: 1 });
    queue.setMemory({ parts: [{ ...part, state: 'loading' }] });
    queue.setMemory({
      parts: [
        {
          ...part,
          state: 'failed',
          error: { code: 'ENGINE', message: 'CUDA out of memory' },
        },
      ],
    });
    await until(() => {
      expect(
        toasts().some((text) =>
          text.includes(
            w().web.entities.memory.offer.failedBecause(
              w().web.entities.frame.job.failure.outOfMemory,
            ),
          ),
        ),
      ).toBe(true);
    });
    click(toastButton('Спробувати знову'));
    await until(() => {
      expect(queue.calls.load).toHaveLength(2);
    });
  });

  it('does not take a failure that stood before the press for the load’s own', async () => {
    const scene = makeQueueScene();
    const { queue } = scene;
    queue.setMemory({
      parts: [
        fakeMemoryPart({
          key: STUB_PART,
          role: 'diffusion',
          name: 'Stub',
          state: 'failed',
          error: { code: 'ENGINE', message: 'CUDA out of memory' },
          neededBy: 1,
        }),
      ],
    });
    await openScene(scene);
    submitWaits(queue, 'vram');
    loadOnlyAnswers(queue);
    const prompt = need(document.body, 'textarea[placeholder="Опис кадру"]') as HTMLTextAreaElement;
    prompt.value = 'yellow ice cream';
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => {
      expect(document.body.querySelector('[data-testid="generate"]')?.textContent).toContain(
        w().common.generate,
      );
    });
    click(need(document.body, '[data-testid="generate"]'));
    await until(() => {
      expect(toasts().some((text) => text.includes(w().common.toMemory))).toBe(true);
    });
    click(toastButton(w().common.toMemory));
    await until(() => {
      expect(queue.calls.load).toHaveLength(1);
    });
    queue.setMemory({ parts: queue.memory.parts.map((one) => ({ ...one })) });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(toasts().some((text) => text.includes(w().web.entities.memory.view.loadFailed))).toBe(
      false,
    );
  });
});

describe('a frame whose room no wait will free', () => {
  it('toasts the way out at once, and «Памʼять» opens the window where the model’s place is set', async () => {
    const scene = makeQueueScene();
    const [waiting] = scene.bird.jobs;
    if (waiting !== undefined) {
      waiting.waitingFor = {
        kind: 'room',
        room: {
          needMb: 4096,
          freeMb: 2628,
          holders: [{ who: 'others', mb: 1000, names: [] }],
          canOffload: false,
          note: 'no-fit',
        },
      };
    }
    await openScene(scene);
    const said = w().web.entities.memory.offer.frameNoFit;
    await until(() => {
      expect(toasts().some((text) => text.includes(said))).toBe(true);
    });
    click(toastButton(said));
    await until(() => {
      expect(document.body.querySelector('[data-testid="memory-popover"]')).not.toBeNull();
    });
  });
});

describe('an engine exit with frames waiting', () => {
  it('shows one toast with the cause, ended by the toast clock like any other (no × of its own)', async () => {
    const { queue } = await openWithAbsentModel();
    queue.setMemory({
      engine: {
        state: 'stopped',
        absent: null,
        alert: { by: 'crash', at: '2026-10-17T10:05:00.000Z', waiting: 2 },
      },
    });
    await until(() => {
      expect(
        toasts().some((text) =>
          text.includes(
            w().web.entities.memory.engine.exitNamed(w().web.entities.memory.engine.exit.crash),
          ),
        ),
      ).toBe(true);
    });
    expect(document.body.querySelector('[data-testid="toast-close"]')).toBeNull();
  });
});
