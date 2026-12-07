import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeAgentStudio, fakeCall } from '../testing/agent-studio.ts';
import { logRows, openAgent, useAgentHarness } from './agent-harness.ts';
import { find, onPage, stubObserver } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useAgentHarness();

describe('the «Агент» section: the log', () => {
  it('brings 50 at a time and the next page by the last seq as the end of the list comes into view', async () => {
    const watching = stubObserver();
    const studio = fakeAgentStudio();
    studio.calls = Array.from({ length: 70 }, (_, i) => fakeCall(70 - i));
    await openAgent(studio);
    await until(() => {
      expect(logRows()).toHaveLength(50);
    });
    expect(studio.pages).toEqual([undefined]);
    expect(find('[data-testid="agent-log-more"]')).toBeNull();
    await until(() => {
      expect(watching.target()).toBe(onPage('[data-testid="agent-log-end"]'));
    });
    watching.reach();
    await until(() => {
      expect(logRows()).toHaveLength(70);
    });
    expect(studio.pages).toEqual([undefined, 21]);
    expect(find('[data-testid="agent-log-end"]')).toBeNull();
  });

  it('puts a call that arrives live on top, and a changed row in place, without asking again', async () => {
    const studio = fakeAgentStudio();
    studio.calls = [fakeCall(2), fakeCall(1)];
    await openAgent(studio);
    await until(() => {
      expect(logRows()).toHaveLength(2);
    });
    studio.pushCall(fakeCall(3, { action: 'generate.submit', agent: 'agent:new' }));
    await until(() => {
      expect(logRows().map((row) => row[1])).toEqual(['new', 'site', 'site']);
    });
    studio.pushCall(fakeCall(3, { agent: 'agent:new', outcome: 'ENGINE_FAILED' }));
    await until(() => {
      expect(logRows()[0]?.[4]).toBe(w().web.widgets.cSettingsAgent.outcome.ENGINE_FAILED);
    });
    expect(logRows()).toHaveLength(3);
    expect(studio.pages).toEqual([undefined]);
  });
});
