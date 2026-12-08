import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useWizardStore, wizardRecord } from './wizard-store.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  localStorage.clear();
});

describe("the first-run window's record", () => {
  it('reads done once the last screen is passed, skipped when it is closed for good before, pending when closed for now', () => {
    const wizard = useWizardStore();
    expect(wizardRecord()).toBe('pending');

    wizard.show('servers');
    wizard.later();
    expect(wizardRecord()).toBe('pending');

    wizard.show();
    wizard.dismiss();
    expect(wizardRecord()).toBe('skipped');

    wizard.show('agents');
    wizard.next();
    expect(wizardRecord()).toBe('done');
    expect(wizard.open).toBe(false);
  });
});
