import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeAgentStudio } from '../testing/agent-studio.ts';
import {
  enter,
  escape,
  openAgent,
  pickAgentSwitch,
  agentPortInput,
  stateParts,
  agentSwitchState,
  maintenanceInput,
  maintenanceOn,
  pressMaintenance,
  typeMaintenance,
  text,
  toasts,
  typeAgentPort,
  useAgentHarness,
} from './agent-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useAgentHarness();

describe('the «Агент» section: the row and the switch', () => {
  it('turns the server on with ONE settings.set and shows the state the events bring', async () => {
    const studio = fakeAgentStudio();
    await openAgent(studio);
    pickAgentSwitch('Увімкнено');
    await until(() => {
      expect(studio.sets).toEqual([{ mcp: { enabled: true } }]);
    });
    await until(() => {
      expect(stateParts()).toEqual([w().web.widgets.cSettingsAgent.state.listening]);
    });
    expect(agentSwitchState()).toEqual({ Вимкнено: false, Увімкнено: true });
    pickAgentSwitch('Вимкнено');
    await until(() => {
      expect(studio.sets).toHaveLength(2);
      expect(stateParts()).toEqual([]);
    });
  });

  it('sends nothing for a press of the lit item and puts the switch back with «Не збережено» on a refusal', async () => {
    const studio = fakeAgentStudio();
    await openAgent(studio);
    pickAgentSwitch('Вимкнено');
    expect(studio.sets).toEqual([]);
    studio.refuseNextSet();
    pickAgentSwitch('Увімкнено');
    await until(() => {
      expect(toasts()).toEqual([w().web.widgets.cSettingsAgent.notSaved]);
    });
    expect(agentSwitchState()).toEqual({ Вимкнено: true, Увімкнено: false });
  });
});

describe('the «Агент» section: the state beside the switch', () => {
  it('offers «Спробувати знову» only after a failure and asks agent.retry once', async () => {
    const studio = fakeAgentStudio();
    studio.status = { ...studio.status, enabled: true, state: 'listening' };
    await openAgent(studio);
    expect(find('[data-testid="agent-retry"]')).toBeNull();

    studio.setStatus({ state: 'failed', reason: 'port-busy' });
    await until(() => {
      expect(find('[data-testid="agent-retry"]')).not.toBeNull();
    });
    expect(onPage('[data-testid="agent-retry"]').getAttribute('aria-label')).toBe(w().common.retry);

    click(onPage('[data-testid="agent-retry"]'));
    await until(() => {
      expect(studio.retries).toBe(1);
      expect(stateParts()).toEqual([w().web.widgets.cSettingsAgent.state.listening]);
    });
    expect(find('[data-testid="agent-retry"]')).toBeNull();
  });
});

describe('the «Агент» section: the port', () => {
  it('commits on leaving the field and on Enter: one settings.set each', async () => {
    const studio = fakeAgentStudio();
    await openAgent(studio);
    (await typeAgentPort('9300')).blur();
    await until(() => {
      expect(studio.sets).toEqual([{ mcp: { port: 9300 } }]);
    });
    await until(() => {
      expect(text('[data-testid="agent-snippet-url"] [data-testid="agent-snippet-text"]')).toBe(
        'http://127.0.0.1:9300/mcp',
      );
    });
    enter(await typeAgentPort('9301'));
    await until(() => {
      expect(studio.sets).toHaveLength(2);
    });
    expect(find('[data-testid="agent-port-refusal"]')).toBeNull();
  });

  it('commits the default for an empty field and sends nothing for the stored port', async () => {
    const studio = fakeAgentStudio();
    studio.status = { ...studio.status, port: 9300, url: 'http://127.0.0.1:9300/mcp' };
    await openAgent(studio);
    (await typeAgentPort('9300')).blur();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(studio.sets).toEqual([]);
    (await typeAgentPort('')).blur();
    await until(() => {
      expect(studio.sets).toEqual([{ mcp: { port: 9243 } }]);
    });
  });

  it('judges what the contract refuses without a call and keeps the typed text', async () => {
    const studio = fakeAgentStudio();
    await openAgent(studio);
    const cases = [
      ['abc', 'Ціле число від 1 до 65535'],
      ['9225', '9223–9232 зайняті Figma'],
      ['9242', 'Порт зарезервовано'],
      ['9270', 'Порт зарезервовано'],
    ] as const;
    for (const [typed, words] of cases) {
      (await typeAgentPort(typed)).blur();
      await until(() => {
        expect(text('[data-testid="agent-port-refusal"]')).toBe(words);
      });
      expect(agentPortInput().value).toBe(typed);
    }
    expect(studio.sets).toEqual([]);
  });

  it('takes the edit back on Esc, keeps the page open, and lets Esc through when there is no edit', async () => {
    const studio = fakeAgentStudio();
    const { router } = await openAgent(studio);
    const input = await typeAgentPort('9300');
    expect(escape(input).defaultPrevented).toBe(true);
    await until(() => {
      expect(agentPortInput().value).toBe('');
    });
    expect(studio.sets).toEqual([]);
    expect(router.currentRoute.value.query.settings).toBe('agent');
    // nothing left to take back: Esc goes to the page, and the page closes
    escape(input);
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBeUndefined();
    });
  });
});

describe('the «Агент» section: «Обслуговування»', () => {
  it('turns on with ONE settings.set, then commits the message on leaving the field and on Enter', async () => {
    const studio = fakeAgentStudio();
    await openAgent(studio);
    pressMaintenance();
    await until(() => {
      expect(studio.sets).toEqual([{ maintenance: { enabled: true } }]);
      expect(maintenanceInput()).not.toBeNull();
    });
    (await typeMaintenance('Back at 18:00')).blur();
    await until(() => {
      expect(studio.sets).toHaveLength(2);
    });
    expect(studio.sets[1]).toEqual({ maintenance: { message: 'Back at 18:00' } });

    enter(await typeMaintenance('Back at 19:00'));
    await until(() => {
      expect(studio.sets[2]).toEqual({ maintenance: { message: 'Back at 19:00' } });
    });
  });

  it('sends nothing for a message left as it was, and puts the switch back with «Не збережено» on a refusal', async () => {
    const studio = fakeAgentStudio();
    studio.settings = {
      ...studio.settings,
      agent: {
        mcp: { enabled: false, port: 9243 },
        maintenance: { enabled: true, message: 'Back at 18:00' },
      },
    };
    await openAgent(studio);
    await until(() => {
      expect(maintenanceInput()?.value).toBe('Back at 18:00');
    });
    (await typeMaintenance('Back at 18:00 ')).blur();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(studio.sets).toEqual([]);

    studio.refuseNextSet();
    pressMaintenance();
    await until(() => {
      expect(toasts()).toEqual([w().web.widgets.cSettingsAgent.notSaved]);
    });
    expect(maintenanceOn()).toBe(true);
  });
});
