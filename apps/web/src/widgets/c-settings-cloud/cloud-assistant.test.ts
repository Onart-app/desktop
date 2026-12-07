import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CCloudAssistant from './c-cloud-assistant/index.vue';

import type { CheckLine } from '../../entities/llm/index.ts';
import type { LlmSettings } from '@onart/contracts';

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});
enableAutoUnmount(afterEach);

const saved = {
  source: 'studio',
  baseUrl: 'http://127.0.0.1:1234/v1',
  apiKeySet: false,
  temperature: 0.7,
} as LlmSettings;

/** A check that found the server reporting the temperature (and that a call is priced). */
const REPORTED: CheckLine = {
  kind: 'ok',
  models: 1,
  knobs: [{ key: 'temperature' }],
  priced: true,
};

/** The card over a `commit` spy that answers «went through»; the temperature slider moved up one step. */
async function moved() {
  const commit = vi.fn(() => Promise.resolve(null));
  const wrapper = mount(CCloudAssistant, {
    attachTo: document.body,
    props: { saved, check: REPORTED, checking: false, commit },
  });
  const slider = wrapper.get('[data-testid="llm-knob-temperature"]');
  await slider.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
  return { commit, wrapper };
}

describe('what the page draws of a server’s report', () => {
  const draw = (check: CheckLine, readOnly = false) =>
    mount(CCloudAssistant, {
      attachTo: document.body,
      props: { saved, check, checking: false, commit: vi.fn(), readOnly },
    });

  it('draws no slider and no limit before a check, after a failed one, or when the server reported none', () => {
    for (const check of [
      { kind: 'none' },
      { kind: 'off', text: 'down' },
      { kind: 'ok', models: 1, knobs: [], priced: false },
    ] satisfies CheckLine[]) {
      const wrapper = draw(check);
      expect(wrapper.find('[data-testid^="llm-knob-"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="llm-limit"]').exists()).toBe(false);
    }
  });

  it('draws the limit only for a server that reports what a call costs', () => {
    expect(draw(REPORTED).find('[data-testid="llm-limit"]').exists()).toBe(true);
    expect(
      draw({ ...REPORTED, priced: false })
        .find('[data-testid="llm-limit"]')
        .exists(),
    ).toBe(false);
  });

  it('reads every row as a fact on a device without the right, the knob and the limit too', () => {
    const wrapper = draw(REPORTED, true);
    expect(wrapper.find('[data-testid="llm-url-fact"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="llm-key-fact"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="llm-knob-temperature-fact"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="llm-limit-fact"]').exists()).toBe(true);
    for (const id of ['llm-url', 'llm-key', 'llm-knob-temperature', 'llm-limit', 'llm-connect']) {
      expect(wrapper.find(`[data-testid="${id}"]`).exists()).toBe(false);
    }
  });
});

describe('the temperature of the assistant server', () => {
  it('is sent 300 ms after the last move', async () => {
    const { commit } = await moved();
    expect(commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(commit).toHaveBeenCalledWith({ temperature: 0.75 }, expect.any(String));
  });

  it('keeps a waiting move when the saved value changes under it', async () => {
    const { commit, wrapper } = await moved();
    await wrapper.setProps({ saved: { ...saved, temperature: 0.9 } });
    await vi.advanceTimersByTimeAsync(300);
    expect(commit).toHaveBeenCalledWith({ temperature: 0.75 }, expect.any(String));
  });

  it('is sent when the card closes before the pause is over', async () => {
    const { commit, wrapper } = await moved();
    wrapper.unmount();
    expect(commit).toHaveBeenCalledWith({ temperature: 0.75 }, expect.any(String));
    await vi.advanceTimersByTimeAsync(1000);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('goes before the connection check on «Підключитися», once', async () => {
    const { commit, wrapper } = await moved();
    await wrapper.get('[data-testid="llm-connect"]').trigger('click');
    await flushPromises();
    expect(commit).toHaveBeenCalledWith({ temperature: 0.75 }, expect.any(String));
    expect(wrapper.emitted('verify')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
