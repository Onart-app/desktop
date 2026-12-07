import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeNetworkStudio } from '../testing/network-studio.ts';
import {
  escape,
  noteParts,
  openNetwork,
  pickSwitch,
  portInput,
  switchState,
  text,
  toasts,
  typePort,
  useNetworkHarness,
} from './network-harness.ts';
import { onPage } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useNetworkHarness();

describe('«Доступ з інших пристроїв»', () => {
  it('sends one settings.set per pick, takes effect at once with no restart note, and raises no toast', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    const before = studio.gets();
    pickSwitch('Вимкнено');
    await until(() => {
      expect(studio.sets).toEqual([{ lan: false }]);
    });
    await until(() => {
      expect(switchState()).toEqual({ Вимкнено: true, Увімкнено: false });
    });
    // the view followed settings.changed
    expect(studio.gets()).toBeGreaterThan(before);
    expect(toasts()).toEqual([]);
    // the network listener closed with the pick: the address for other devices stays where it is, no restart
    expect(text('[data-testid="network-others"] [data-testid="network-address-text"]')).toBe(
      'http://192.168.1.20:9240',
    );
  });

  it('says why the studio closed the access by itself on a network it had not been used on', async () => {
    const studio = fakeNetworkStudio();
    studio.settings = { ...studio.settings, network: { ...studio.settings.network, lan: false } };
    studio.networkInForce = {
      ...studio.networkInForce,
      lan: false,
      notice: { reason: 'unknown-network', network: 'Cafe', at: '2026-10-18T10:00:00.000Z' },
    };
    await openNetwork(studio);
    expect(switchState()).toEqual({ Вимкнено: true, Увімкнено: false });
    expect(noteParts('network-lan-note')).toEqual([w().web.shared.lib.lanWords.newNetwork('Cafe')]);
  });

  it('sends nothing for the pick that is already on', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    pickSwitch('Увімкнено');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(studio.sets).toEqual([]);
  });

  it('puts the switch back and says so when the studio refuses', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    studio.refuseNextSet();
    pickSwitch('Вимкнено');
    await until(() => {
      expect(toasts()).toEqual([w().web.entities.workspace.look.notSaved]);
    });
    expect(switchState()).toEqual({ Вимкнено: false, Увімкнено: true });
    expect(studio.sets).toEqual([{ lan: false }]);
  });
});

describe('«Порт»', () => {
  it('commits on leaving the field: one settings.set, and the port is in force at once with no note', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    (await typePort('9300')).blur();
    await until(() => {
      expect(studio.sets).toEqual([{ port: 9300 }]);
    });
    await until(() => {
      expect(studio.networkInForce.port).toBe(9300);
    });
    expect(noteParts('network-port-note')).toEqual([]);
    expect(portInput().value).toBe('9300');
    expect(toasts()).toEqual([]);
  });

  it('says «Порт зайнятий» when another program holds the port, and keeps the text', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    studio.refuseNextSet({ key: 'network.port', reason: 'busy', port: 9300 });
    (await typePort('9300')).blur();
    await until(() => {
      expect(text('[data-testid="network-refusal"]')).toBe(w().web.shared.lib.portField.busy);
    });
    expect(portInput().value).toBe('9300');
  });

  it('takes the edit back on Esc, keeps the page open, and lets Esc through when there is no edit', async () => {
    const studio = fakeNetworkStudio();
    const { router } = await openNetwork(studio);
    const input = await typePort('9300');
    expect(escape(input).defaultPrevented).toBe(true);
    await until(() => {
      expect(portInput().value).toBe('');
    });
    expect(studio.sets).toEqual([]);
    expect(router.currentRoute.value.query.settings).toBe('network');
    // nothing left to take back: Esc goes to the page, and the page closes
    escape(input);
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBeUndefined();
    });
  });

  it('refuses what is not a whole number from 1 to 65535 without a call, and keeps the text', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    for (const typed of ['abc', '0', '65536', '92.5']) {
      (await typePort(typed)).blur();
      await until(() => {
        expect(text('[data-testid="network-refusal"]')).toBe(w().web.shared.lib.portField.number);
      });
      expect(portInput().value).toBe(typed);
    }
    expect(onPage('[data-testid="network-refusal"]').getAttribute('role')).toBe('alert');
    expect(studio.sets).toEqual([]);
  });

  it('says «Порт не прийнято» when the studio refuses, and keeps the text', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    studio.refuseNextSet();
    (await typePort('9300')).blur();
    await until(() => {
      expect(text('[data-testid="network-refusal"]')).toBe(w().web.shared.lib.portField.studio);
    });
    expect(portInput().value).toBe('9300');
    expect(studio.sets).toEqual([{ port: 9300 }]);
  });
});
