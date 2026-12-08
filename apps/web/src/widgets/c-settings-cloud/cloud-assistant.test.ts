import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CCloudServer from './c-cloud-server/index.vue';

import type { CheckLine } from '../../entities/llm/index.ts';
import type { LlmServer, LlmSettings } from '@onart/contracts';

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

const server: LlmServer = {
  id: 'llm-1',
  address: 'http://127.0.0.1:1234/v1',
  host: '127.0.0.1:1234',
  keySet: false,
};
const saved = {
  source: 'external',
  baseUrl: server.address,
  apiKeySet: false,
  temperature: 0.7,
  servers: [server, { ...server, id: 'llm-2', address: 'http://10.0.0.2/v1', host: '10.0.0.2' }],
  active: 'llm-1',
} as LlmSettings;

/** A check that found the server reporting the temperature. */
const REPORTED: CheckLine = {
  kind: 'ok',
  models: 1,
  knobs: [{ key: 'temperature' }],
  priced: true,
};

/** The page of `one` over a `commit` spy that answers «went through». */
const draw = (check: CheckLine, one: LlmServer = server, readOnly = false) => {
  const commit = vi.fn(() => Promise.resolve(null));
  const wrapper = mount(CCloudServer, {
    attachTo: document.body,
    props: { server: one, saved, check, models: [], commit, readOnly },
  });
  return { commit, wrapper };
};

/** The page of the server in use, its temperature slider moved up one step. */
async function moved() {
  const drawn = draw(REPORTED);
  await drawn.wrapper
    .get('[data-testid="server-knob-temperature"]')
    .trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
  return drawn;
}

describe('what a server’s page draws of its report', () => {
  it('draws no slider before a check, after a failed one, when the server reported none, or on a server not in use', () => {
    for (const check of [
      { kind: 'none' },
      { kind: 'off', text: 'down' },
      { kind: 'ok', models: 1, knobs: [], priced: false },
    ] satisfies CheckLine[]) {
      expect(draw(check).wrapper.find('[data-testid^="server-knob-"]').exists()).toBe(false);
    }
    const other = saved.servers?.[1] ?? server;
    expect(draw(REPORTED, other).wrapper.find('[data-testid^="server-knob-"]').exists()).toBe(
      false,
    );
  });

  it('puts the assistant on a server not in use by one settings.set of llm.active', async () => {
    const other = saved.servers?.[1] ?? server;
    const { commit, wrapper } = draw(REPORTED, other);
    await wrapper.get('[data-testid="server-in-use"]').trigger('click');
    expect(commit).toHaveBeenCalledWith({ active: 'llm-2' });
  });
});

describe('the temperature of the server in use', () => {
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

  it('is sent when the page closes before the pause is over', async () => {
    const { commit, wrapper } = await moved();
    wrapper.unmount();
    expect(commit).toHaveBeenCalledWith({ temperature: 0.75 }, expect.any(String));
    await vi.advanceTimersByTimeAsync(1000);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
