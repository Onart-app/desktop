import { describe, expect, it } from 'vitest';

import { crashPage, crashReason, hangPage } from './crash-page.ts';
import { actionUrl } from './shell-page.ts';

describe('crashReason', () => {
  it('takes the lines from just before the last failure to the end', () => {
    const log = [
      'boot',
      'ready',
      'job 1',
      'Error: EMFILE too many open files',
      '  at open',
      '  at run',
    ].join('\n');
    expect(crashReason(log).split('\n')).toEqual([
      'job 1',
      'Error: EMFILE too many open files',
      '  at open',
      '  at run',
    ]);
  });

  it('shows at most eight lines, from the failure on', () => {
    const lines = [
      'Error: boom',
      ...Array.from({ length: 20 }, (_, n) => `  at frame ${String(n)}`),
    ];
    expect(crashReason(lines.join('\n')).split('\n')).toHaveLength(8);
  });

  it('falls back to the last five lines when nothing names a failure', () => {
    const log = Array.from({ length: 12 }, (_, n) => `line ${String(n)}`).join('\r\n');
    expect(crashReason(log).split('\n')).toEqual([
      'line 7',
      'line 8',
      'line 9',
      'line 10',
      'line 11',
    ]);
  });

  it('is empty for an empty log', () => {
    expect(crashReason('')).toBe('');
    expect(crashReason('\n  \n')).toBe('');
  });
});

describe('crashPage', () => {
  it('has the reason, a retry and a log button and no script', () => {
    const { html } = crashPage('Error: boom');
    expect(html).toContain('Error: boom');
    expect(html).toContain(`href="${actionUrl('retry')}"`);
    expect(html).toContain(`href="${actionUrl('log')}"`);
    expect(html).not.toContain('<script');
    expect(html).toContain("default-src 'none'");
  });

  it('escapes the log', () => {
    const { html } = crashPage('<img src=x onerror=alert(1)> & "quoted"');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&amp;');
  });

  it('still offers the button when the log says nothing', () => {
    const { html } = crashPage('');
    expect(html).not.toContain('<pre>');
    expect(html).toContain(actionUrl('retry'));
  });
});

describe('hangPage', () => {
  it('offers a restart of the backend, not a retry', () => {
    const { html } = hangPage();
    expect(html).toContain(`href="${actionUrl('restart-backend')}"`);
    expect(html).toContain(`href="${actionUrl('log')}"`);
    expect(html).not.toContain(actionUrl('retry'));
  });
});
