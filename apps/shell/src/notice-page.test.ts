import { describe, expect, it } from 'vitest';

import { problemPage, startFailurePage, stopFailedPage } from './notice-page.ts';
import { actionUrl } from './shell-page.ts';
import { words } from './speech.ts';

import type { StartProblem } from './start-problem.ts';

const HELD: StartProblem = {
  kind: 'port-held',
  port: 9240,
  pid: 900,
  exePath: 'C:\\Other\\app.exe',
};
const HELD_UNKNOWN: StartProblem = {
  kind: 'port-held',
  port: 9240,
  pid: undefined,
  exePath: undefined,
};
const PROBLEMS: readonly StartProblem[] = [
  HELD,
  HELD_UNKNOWN,
  { kind: 'port-answers', port: 9240, status: 404 },
  { kind: 'database-newer', logTail: 'line' },
  { kind: 'migration-failed', logTail: 'line' },
  { kind: 'timeout', seconds: 60, stopped: true, logTail: 'line' },
  { kind: 'timeout', seconds: 130, stopped: false, logTail: 'line' },
  { kind: 'busy', logTail: 'line' },
  { kind: 'build-mismatch', server: 'dev', shell: '1.0.0+x' },
  { kind: 'other-copy', port: 9240 },
  { kind: 'failed', message: 'boom', logTail: '' },
];

const pagesOf = (): string[] => [
  ...PROBLEMS.map((problem) => problemPage(problem).html),
  stopFailedPage().html,
  startFailurePage('why').html,
];

describe('the shell pages', () => {
  it('every page is a complete document that loads nothing, has no script and only action links', () => {
    for (const html of pagesOf()) {
      expect(html.startsWith('<!doctype html>')).toBe(true);
      expect(html).toContain("default-src 'none'");
      expect(html).not.toMatch(/<script|<link|<img|<iframe|src=/i);
      for (const [, target] of html.matchAll(/href="([^"]*)"/g)) {
        expect(target).toMatch(/^onart-action:/);
      }
    }
  });

  it('names the program that holds the port by its file name, or says it is unknown', () => {
    const known = problemPage(HELD).html;
    expect(known).toContain('9240');
    expect(known).toContain('app.exe');
    expect(known).not.toContain('C:\\Other');
    expect(problemPage(HELD_UNKNOWN).html).toContain(words().noticePage.unknownProgram);
  });

  it('says «stopped» only when the launcher stopped the server', () => {
    const stopped = problemPage({ kind: 'timeout', seconds: 60, stopped: true, logTail: '' }).html;
    const kept = problemPage({ kind: 'timeout', seconds: 130, stopped: false, logTail: '' }).html;
    expect(stopped).toContain(words().noticePage.timeoutStopped);
    expect(kept).not.toContain(words().noticePage.timeoutStopped);
  });

  it('gives a server of another build, or one that does not answer, the restart, and the rest a retry', () => {
    const restart = actionUrl('restart-backend');
    const retry = actionUrl('retry');
    const mismatch = problemPage({ kind: 'build-mismatch', server: 'dev', shell: 'x' }).html;
    expect(mismatch).toContain(restart);
    expect(mismatch).not.toContain(retry);
    expect(problemPage({ kind: 'busy', logTail: '' }).html).toContain(restart);
    expect(problemPage(HELD).html).toContain(retry);
    expect(problemPage(HELD).html).not.toContain(restart);
    // the other copy’s page has the one button that closes it
    for (const problem of PROBLEMS.filter((one) => one.kind !== 'other-copy')) {
      expect(problemPage(problem).html).toContain(actionUrl('log'));
    }
  });

  it('adds «Вийти» only where the shell has no tray yet', () => {
    expect(problemPage(HELD).html).not.toContain(actionUrl('quit'));
    expect(problemPage(HELD, { quit: true }).html).toContain(actionUrl('quit'));
    expect(startFailurePage('why').html).toContain(actionUrl('quit'));
  });

  it('puts the log tail in a block, escaped, and leaves the block out when the log is empty', () => {
    const withLog = problemPage({
      kind: 'timeout',
      seconds: 60,
      stopped: true,
      logTail: '<b>x</b> & "y"',
    }).html;
    expect(withLog).toContain('<pre>&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;</pre>');
    expect(problemPage({ kind: 'failed', message: 'boom', logTail: '  ' }).html).not.toContain(
      '<pre>',
    );
  });

  it('escapes a message, a reason and an exe path that come from outside', () => {
    expect(
      problemPage({ kind: 'failed', message: '<script>alert(1)</script>', logTail: '' }).html,
    ).not.toContain('<script>');
    expect(
      problemPage({ kind: 'port-held', port: 1, pid: 2, exePath: 'C:\\a<b>.exe' }).html,
    ).not.toContain('a<b>');
    expect(startFailurePage('<img src=x>').html).not.toContain('<img');
  });
});
