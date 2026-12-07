import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeNetworkStudio } from '../testing/network-studio.ts';
import { setHost } from '../testing/host.ts';
import { useActStore } from '../shared/lib/index.ts';
import { click } from './gallery-harness.ts';
import { escape, openNetwork, toasts, typeSettled, useNetworkHarness } from './network-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useNetworkHarness();

const switchEl = () => onPage('[data-testid="network-password-switch"]');
const on = () => switchEl().getAttribute('aria-checked') === 'true';
const field = () => onPage('[data-testid="network-password-field"] input') as HTMLInputElement;
const refusal = () => find('[data-testid="network-refusal"]')?.textContent.trim();
const note = () => find('[data-testid="network-password-note"]')?.textContent.trim();
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const withPassword = (passwordOn: boolean) => {
  const studio = fakeNetworkStudio();
  studio.settings = { ...studio.settings, access: { passwordSet: true, passwordOn } };
  return studio;
};

describe('the «Пароль» row of «Мережа»', () => {
  it('shows a stored password as dots, never its text', async () => {
    await openNetwork(withPassword(false));
    expect(field().value).toBe('');
    expect(field().placeholder).toBe('••••••••');
    expect(on()).toBe(false);
  });

  it('saves on leaving the field: one settings.set, the first password turns the switch on, the draft is cleared', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    (await typeSettled(field(), 'hunter22')).blur();
    await until(() => {
      expect(studio.accessSets).toEqual([{ password: 'hunter22', passwordOn: true }]);
    });
    await until(() => {
      expect(on()).toBe(true);
    });
    expect(studio.sets).toEqual([]);
    expect(field().value).toBe('');
    expect(field().placeholder).toBe('••••••••');
    // nothing says the password: no toast, no row in the journal
    expect(toasts()).toEqual([]);
    expect(useActStore().rows).toEqual([]);
  });

  it('changes the password while the switch is off and leaves the switch off', async () => {
    const studio = withPassword(false);
    await openNetwork(studio);
    (await typeSettled(field(), 'another-one')).blur();
    await until(() => {
      expect(studio.accessSets).toEqual([{ password: 'another-one' }]);
    });
    await until(() => {
      expect(field().value).toBe('');
    });
    expect(on()).toBe(false);
  });

  it('changes nothing when an empty field is left', async () => {
    const studio = withPassword(true);
    await openNetwork(studio);
    field().focus();
    field().blur();
    await settle();
    expect(studio.accessSets).toEqual([]);
    expect(on()).toBe(true);
  });

  it('refuses a short password under the field, keeps the typed text and sends nothing', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    (await typeSettled(field(), 'abc')).blur();
    await until(() => {
      expect(refusal()).toBe(w().web.widgets.cSettingsNetwork.password.min(4));
    });
    expect(studio.accessSets).toEqual([]);
    expect(field().value).toBe('abc');
    // the caret goes back into the field, so Esc can take the edit back
    expect(document.activeElement).toBe(field());
    // typing takes the refusal away
    await typeSettled(field(), 'abcd');
    await until(() => {
      expect(refusal()).toBeUndefined();
    });
  });

  it('keeps the typed text and says «Не збережено» when the studio refuses', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    await typeSettled(field(), 'hunter22');
    studio.refuseNextSet();
    field().blur();
    await until(() => {
      expect(refusal()).toBe(w().web.entities.workspace.look.notSaved);
    });
    expect(field().value).toBe('hunter22');
    expect(on()).toBe(false);
  });

  it('takes the edit back on Esc, keeps the page open, and lets Esc through when there is no edit', async () => {
    const studio = fakeNetworkStudio();
    const { router } = await openNetwork(studio);
    const input = await typeSettled(field(), 'abc');
    expect(escape(input).defaultPrevented).toBe(true);
    await until(() => {
      expect(field().value).toBe('');
    });
    expect(studio.accessSets).toEqual([]);
    expect(router.currentRoute.value.query.settings).toBe('network');
    escape(input);
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBeUndefined();
    });
  });

  it('turns the switch off and on again as ONE settings.set each, keeping the password', async () => {
    const studio = withPassword(true);
    await openNetwork(studio);
    click(switchEl());
    await until(() => {
      expect(studio.accessSets).toEqual([{ passwordOn: false }]);
    });
    await until(() => {
      expect(on()).toBe(false);
    });
    expect(field().placeholder).toBe('••••••••');
    click(switchEl());
    await until(() => {
      expect(studio.accessSets).toEqual([{ passwordOn: false }, { passwordOn: true }]);
    });
    await until(() => {
      expect(on()).toBe(true);
    });
  });

  it('puts the switch back and says «Не збережено» when the studio refuses it', async () => {
    const studio = withPassword(true);
    await openNetwork(studio);
    studio.refuseNextSet();
    click(switchEl());
    await until(() => {
      expect(toasts()).toEqual([w().web.entities.workspace.look.notSaved]);
    });
    expect(on()).toBe(true);
  });

  it('keeps the switch off with no password: the field takes the focus and its note says to set it first', async () => {
    const studio = fakeNetworkStudio();
    await openNetwork(studio);
    click(switchEl());
    await until(() => {
      expect(document.activeElement).toBe(field());
    });
    expect(note()).toBe(w().web.widgets.cSettingsNetwork.password.setFirst);
    expect(on()).toBe(false);
    expect(studio.accessSets).toEqual([]);
    // the first valid save turns it on
    (await typeSettled(field(), 'hunter22')).blur();
    await until(() => {
      expect(on()).toBe(true);
    });
    expect(note()).toBeUndefined();
  });

  it('forgets the ask on Esc and on leaving the field empty', async () => {
    await openNetwork(fakeNetworkStudio());
    click(switchEl());
    await until(() => {
      expect(note()).toBe(w().web.widgets.cSettingsNetwork.password.setFirst);
    });
    escape(field());
    await until(() => {
      expect(note()).toBeUndefined();
    });
    click(switchEl());
    await until(() => {
      expect(note()).toBe(w().web.widgets.cSettingsNetwork.password.setFirst);
    });
    field().blur();
    await until(() => {
      expect(note()).toBeUndefined();
    });
  });
});

describe('the «Пароль» row on another device', () => {
  it('shows the switch’s value as text, with no field and no switch', async () => {
    setHost('192.168.1.20');
    await openNetwork(withPassword(true));
    expect(find('[data-testid="network-password-field"]')).toBeNull();
    expect(find('[data-testid="network-password-switch"]')).toBeNull();
    expect(
      onPage(
        '[data-testid="network-password-row"] [data-testid="setting-fact"]',
      ).textContent.trim(),
    ).toBe(w().common.onOffWord(true));
  });
});

describe('the first enable of the access switch', () => {
  const lanOff = () => {
    const studio = fakeNetworkStudio();
    studio.settings = { ...studio.settings, network: { ...studio.settings.network, lan: false } };
    studio.networkInForce = { ...studio.networkInForce, lan: false };
    return studio;
  };
  const lanSwitch = () => onPage('[data-testid="network-lan-switch"]');

  it('asks the password first: the access stays off until it is saved, then turns on', async () => {
    const studio = lanOff();
    await openNetwork(studio);
    click(lanSwitch());
    await until(() => {
      expect(document.activeElement).toBe(field());
    });
    expect(studio.sets).toEqual([]);
    expect(lanSwitch().getAttribute('aria-checked')).toBe('false');
    (await typeSettled(field(), 'secret-1')).blur();
    await until(() => {
      expect(studio.sets).toEqual([{ lan: true }]);
    });
    expect(studio.accessSets).toEqual([{ password: 'secret-1', passwordOn: true }]);
    await until(() => {
      expect(lanSwitch().getAttribute('aria-checked')).toBe('true');
    });
  });

  it('turns nothing on when the password is given up, and a later password does not turn the access on', async () => {
    const studio = lanOff();
    await openNetwork(studio);
    click(lanSwitch());
    await until(() => {
      expect(document.activeElement).toBe(field());
    });
    escape(field());
    await until(() => {
      expect(note()).toBeUndefined();
    });
    (await typeSettled(field(), 'secret-1')).blur();
    await until(() => {
      expect(studio.accessSets).toEqual([{ password: 'secret-1', passwordOn: true }]);
    });
    expect(studio.sets).toEqual([]);
  });

  it('turns on at once when a password is already stored, and leaves a row in the action history', async () => {
    const studio = lanOff();
    studio.settings = { ...studio.settings, access: { passwordSet: true, passwordOn: true } };
    await openNetwork(studio);
    click(lanSwitch());
    await until(() => {
      expect(studio.sets).toEqual([{ lan: true }]);
    });
    await until(() => {
      expect(useActStore().rows.map((row) => row.label)).toEqual([
        `${w().common.lanAccess} ${w().common.onOffWord(true).toLowerCase()}`,
      ]);
    });
    expect(studio.accessSets).toEqual([]);
  });

  it('turns a stored password on with the access when its switch is off, in the same write', async () => {
    const studio = lanOff();
    studio.settings = { ...studio.settings, access: { passwordSet: true, passwordOn: false } };
    await openNetwork(studio);
    click(lanSwitch());
    await until(() => {
      expect(studio.sets).toEqual([{ lan: true }]);
    });
    expect(studio.accessSets).toEqual([{ passwordOn: true }]);
    expect(studio.settings.access).toEqual({ passwordSet: true, passwordOn: true });
  });
});
