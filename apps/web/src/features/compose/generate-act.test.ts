import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { computed, createApp, ref } from 'vue';

import { PROJECT_SCOPE } from '../../entities/project/index.ts';
import { qwenInfo, withAreaMode } from '../../testing/fake-models.ts';
import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { useDraftStore } from './draft-store.ts';
import { useAct } from './generate-act.ts';
import { profileChoices } from './profiles.ts';

import type { AreaKind, GenerationRequest, ProjectId, ThreadId } from '@onart/contracts';
import type { AssistantGap } from './assistant-gap.ts';
import type { Composer } from './composer.ts';
import type { GenerateOutcome, Sender, useEngineMissing } from './generate-send.ts';

const FRAME = 'frm_000000000a' as const;
const BOUNDS = { x: 10, y: 20, width: 40, height: 50 };

beforeEach(() => {
  clearToasts();
});

/** A panel on a frame with a painted mask of edit and detail areas, a prompt for the edit areas, and a studio whose assistant answers `describe`. */
function panel(
  describe: () => Promise<{ areas: { bounds: typeof BOUNDS; positive: string }[] }>,
  setup: PanelSetup = {},
) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const info = withAreaMode(qwenInfo());
  const choice = profileChoices(info, []).find((entry) => entry.key === 'standard');
  if (choice === undefined) {
    throw new Error('no profile');
  }
  const draft = useDraftStore();
  draft.selectModel(info, choice);
  draft.addRefs([{ kind: 'frame', id: FRAME, name: '', thumb: '' }], true);
  draft.mask = { id: 'ast_000000000d', width: 1024, height: 1024, detail: { areas: 1 } };
  draft.prompt = setup.prompt ?? 'repaint the car red';
  draft.count = 1;
  const asked: unknown[] = [];
  const corrected: unknown[] = [];
  const sent: GenerationRequest[] = [];
  const sender = {
    client: {
      settings: { prompts: () => Promise.resolve({ routes: setup.routes ?? {} }) },
      prompt: {
        detail: (input: unknown) => {
          asked.push(input);
          return describe();
        },
        correct: (input: unknown) => {
          corrected.push(input);
          return (setup.correct ?? (() => Promise.reject(new Error('no assistant'))))();
        },
      },
    },
    busy: ref(false),
    send: (request: GenerationRequest): Promise<GenerateOutcome> => {
      sent.push(request);
      return Promise.resolve('sent');
    },
  } as unknown as Sender;
  const composer = {
    info: computed(() => info),
    choice: computed(() => choice),
    models: computed(() => [info]),
  } as unknown as Composer;
  const scope = {
    project: ref(null),
    projectId: ref('prj_0000000001' as ProjectId),
    threadId: ref('thr_0000000001' as ThreadId),
    favorites: ref(false),
  };
  const app = createApp({}).use(pinia).provide(PROJECT_SCOPE, scope);
  const engine = { missing: ref(false) } as unknown as ReturnType<typeof useEngineMissing>;
  const act = app.runWithContext(() =>
    useAct(composer, draft, sender, { engine, assistant: () => setup.gap ?? null }),
  );
  return { act, asked, corrected, sent };
}

/** What a test changes in the panel: the typed prompt, the profile's switches, why the assistant cannot answer, and what it answers a `prompt.correct`. */
interface PanelSetup {
  prompt?: string;
  gap?: AssistantGap;
  routes?: Partial<Record<AreaKind, boolean>>;
  correct?: () => Promise<{ positive: string }>;
}

describe('«Згенерувати» on a mask of edit and detail areas', () => {
  it('has the assistant write the detail areas’ texts once and sends them with the request, the prompt staying the edit areas’', async () => {
    const { act, asked, sent } = panel(() =>
      Promise.resolve({ areas: [{ bounds: BOUNDS, positive: 'a sharp silver car' }] }),
    );

    expect(await act.generate()).toBe('sent');

    expect(asked).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      prompt: 'repaint the car red',
      detail: { areas: [{ bounds: BOUNDS, prompt: 'a sharp silver car' }] },
    });
  });

  it('sends the areas with the detail kind’s default text when the assistant fails', async () => {
    const { act, sent } = panel(() => Promise.reject(new Error('no assistant')));

    expect(await act.generate()).toBe('sent');

    expect(sent[0]?.detail).toEqual({});
  });
});

describe('«Згенерувати» on areas while the assistant cannot answer', () => {
  const gap: AssistantGap = { kind: 'failed', text: 'The assistant failed', failed: true };
  const never = () => Promise.reject(new Error('a call the studio would refuse'));

  it('sends no call for the detail areas or the fix prompt, goes on without them and says why, the failure kept for the bell', async () => {
    const { act, asked, corrected, sent } = panel(never, {
      prompt: '',
      routes: { edit: true, detail: true },
      gap,
    });

    expect(await act.generate()).toBe('sent');

    expect(asked).toHaveLength(0);
    expect(corrected).toHaveLength(0);
    expect(sent[0]?.detail).toEqual({});
    expect(toasts.map(({ text, failed }) => ({ text, failed }))).toEqual([
      { text: w().web.features.compose.areaWrite.without(gap.text), failed: true },
      { text: w().web.features.compose.detailWrite.without(gap.text), failed: true },
    ]);
  });
});

describe('«Згенерувати» on areas follows the profile’s routes', () => {
  const nothing = () => Promise.resolve({ areas: [{ bounds: BOUNDS, positive: 'x' }] });
  const unavailable = () =>
    Promise.reject(
      Object.assign(new Error('English line'), {
        code: 'LLM_UNAVAILABLE',
        data: { reason: 'no-model' },
      }),
    );

  it('sends the detail areas with the ready text and asks no assistant when the detail switch is off', async () => {
    const { act, asked, sent } = panel(nothing, { routes: { detail: false } });

    expect(await act.generate()).toBe('sent');

    expect(asked).toHaveLength(0);
    expect(sent[0]?.detail).toEqual({});
  });

  it('has the assistant write the fix prompt when its switch is on and no prompt was typed', async () => {
    const { act, corrected, sent } = panel(nothing, {
      prompt: '',
      routes: { edit: true, detail: false },
      correct: () => Promise.resolve({ positive: 'make the car red' }),
    });

    expect(await act.generate()).toBe('sent');

    expect(corrected).toMatchObject([{ areaKind: 'edit', positive: '' }]);
    expect(sent[0]?.prompt).toBe('make the car red');
  });

  it('goes with the ready text and says why when the assistant is unavailable', async () => {
    const { act, sent } = panel(nothing, {
      prompt: '',
      routes: { edit: true, detail: false },
      correct: unavailable,
    });

    expect(await act.generate()).toBe('sent');

    expect(sent[0]?.prompt).toBe('');
    expect(toasts).toHaveLength(1);
  });

  it('sends a typed prompt as it is whatever the switch says', async () => {
    const { act, corrected, sent } = panel(nothing, {
      prompt: 'my own',
      routes: { edit: true, detail: false },
    });

    await act.generate();

    expect(corrected).toHaveLength(0);
    expect(sent[0]?.prompt).toBe('my own');
  });
});
