import { describe, expect, it, vi } from 'vitest';

import { judgePort, portFieldListeners, portText } from './port-field.ts';
import { until } from '../../testing/until.ts';

const rules = { fallback: 9243, number: 'number', figma: 'Figma' };

describe('judgePort', () => {
  it('takes the empty text as the fallback and a good port as itself', () => {
    expect(judgePort('', rules)).toEqual({ ok: true, port: 9243 });
    expect(judgePort(' 9300 ', rules)).toEqual({ ok: true, port: 9300 });
  });

  it('refuses what is no port, the Figma range and what the extra rule refuses', () => {
    expect(judgePort('9.5', rules)).toEqual({ ok: false, text: 'number' });
    expect(judgePort('0', rules)).toEqual({ ok: false, text: 'number' });
    expect(judgePort('65536', rules)).toEqual({ ok: false, text: 'number' });
    expect(judgePort('9225', rules)).toEqual({ ok: false, text: 'Figma' });
    const more = (port: number) => (port === 9242 ? 'taken' : null);
    expect(judgePort('9242', { ...rules, more })).toEqual({ ok: false, text: 'taken' });
    expect(judgePort('9241', { ...rules, more })).toEqual({ ok: true, port: 9241 });
  });
});

describe('portText', () => {
  it('leaves the default port to the placeholder', () => {
    expect(portText(9243, 9243)).toBe('');
    expect(portText(9300, 9243)).toBe('9300');
  });
});

describe('portFieldListeners', () => {
  it('blurs the field on Enter and commits when focus leaves a focused window only', () => {
    const commit = vi.fn(() => false);
    const { onKeydown, onFocusOut } = portFieldListeners(commit);
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    onKeydown(
      Object.defineProperty(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter' }),
        'target',
        {
          value: input,
        },
      ),
    );
    expect(document.activeElement).not.toBe(input);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    onFocusOut();
    expect(commit).not.toHaveBeenCalled();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    onFocusOut();
    expect(commit).toHaveBeenCalledOnce();
    input.remove();
    vi.restoreAllMocks();
  });

  it('puts the caret back into the field when the commit was refused', async () => {
    const refused = vi.fn(() => Promise.resolve(true));
    const { onFocusOut } = portFieldListeners(refused);
    const input = document.createElement('input');
    document.body.append(input);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    input.focus();
    input.blur();
    onFocusOut(Object.defineProperty(new FocusEvent('focusout'), 'target', { value: input }));
    await until(() => {
      expect(document.activeElement).toBe(input);
    });
    input.blur();
    const accepted = portFieldListeners(() => Promise.resolve(false));
    accepted.onFocusOut(
      Object.defineProperty(new FocusEvent('focusout'), 'target', { value: input }),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(document.activeElement).not.toBe(input);
    input.remove();
    vi.restoreAllMocks();
  });
});
