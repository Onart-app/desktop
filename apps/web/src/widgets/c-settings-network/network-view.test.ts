import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { PORT_WORDS } from '../../shared/lib/index.ts';
import { checkPort, isPhoneForm, portDraft, portNote } from './network-view.ts';

describe('isPhoneForm: the form follows the host, not the width', () => {
  it('is the PC form on this PC under any of its own names', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]', '::1', 'LOCALHOST']) {
      expect(isPhoneForm(host)).toBe(false);
    }
  });

  it('is the phone form on any other host', () => {
    for (const host of ['192.168.1.20', 'pc.tailnet.ts.net', '10.0.0.4', 'example.com']) {
      expect(isPhoneForm(host)).toBe(true);
    }
  });
});

describe('portNote', () => {
  const base = { configured: 9240, inForce: 9240, pinned: false, refusal: null };

  it('is empty while the port is the one in force', () => {
    expect(portNote(base)).toEqual({ kind: 'facts', parts: [] });
  });

  it('never waits for a restart: a configured port that differs says nothing, but for a --port process', () => {
    expect(portNote({ ...base, configured: 9300 })).toEqual({ kind: 'facts', parts: [] });
    expect(portNote({ ...base, configured: 9300, pinned: true })).toEqual({
      kind: 'facts',
      parts: [w().web.shared.lib.lanWords.pinned, w().web.widgets.cSettingsNetwork.portNow(9240)],
    });
  });

  it('puts a refusal before everything else', () => {
    const refused = w().web.shared.lib.portField.studio;
    expect(portNote({ ...base, configured: 9300, refusal: refused })).toEqual({
      kind: 'refusal',
      text: refused,
    });
  });
});

describe('checkPort', () => {
  it('takes a whole number from 1 to 65535', () => {
    expect(checkPort('9300')).toEqual({ ok: true, port: 9300 });
    expect(checkPort(' 1 ')).toEqual({ ok: true, port: 1 });
    expect(checkPort('65535')).toEqual({ ok: true, port: 65_535 });
  });

  it('reads an empty field as the default port', () => {
    expect(checkPort('')).toEqual({ ok: true, port: 9240 });
    expect(checkPort('   ')).toEqual({ ok: true, port: 9240 });
  });

  it('refuses what is not a whole number in range', () => {
    for (const text of ['abc', '92.5', '-1', '0', '65536', '1e3', '99999', '９２４０']) {
      expect(checkPort(text)).toEqual({ ok: false, text: PORT_WORDS.number });
    }
  });

  it('refuses the Figma range, both ends included', () => {
    for (const text of ['9223', '9230', '9232']) {
      expect(checkPort(text)).toEqual({ ok: false, text: PORT_WORDS.figma });
    }
    expect(checkPort('9222').ok).toBe(true);
    expect(checkPort('9233').ok).toBe(true);
  });
});

describe('the small pure things', () => {
  it('leaves the default port out of the field so its placeholder draws it', () => {
    expect(portDraft(9240)).toBe('');
    expect(portDraft(9300)).toBe('9300');
  });
});
