import { describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeAgentStudio } from '../testing/agent-studio.ts';
import { openAgent, toasts, useAgentHarness } from './agent-harness.ts';
import { click } from './gallery-harness.ts';
import { onPage } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useAgentHarness();

describe('the «Агент» section: the address and the blocks to copy', () => {
  it('copies the address with a toast, and says so when there is no clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await openAgent(fakeAgentStudio());
    click(onPage('[data-testid="agent-snippet-url"] [data-testid="agent-snippet-copy"]'));
    await until(() => {
      expect(toasts()).toEqual([w().web.shared.ui.toast.copied]);
    });
    expect(writeText).toHaveBeenCalledWith('http://127.0.0.1:9243/mcp');
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('no')) } });
    click(onPage('[data-testid="agent-snippet-url"] [data-testid="agent-snippet-copy"]'));
    await until(() => {
      expect(toasts()).toContain(w().web.shared.ui.toast.notCopied);
    });
  });
});
