import { describe, expect, it } from 'vitest';

import { throttleDownloadProgress } from './download-progress.ts';

import type { DownloadProgress } from '@onart/core';

const setup = () => {
  let time = 0;
  const sent: DownloadProgress[] = [];
  const report = throttleDownloadProgress(
    (progress) => sent.push(progress),
    () => time,
  );
  return { sent, report, at: (ms: number) => (time = ms) };
};

describe('throttleDownloadProgress', () => {
  it('passes the first report and then only a new whole percent', () => {
    const { sent, report } = setup();
    report(0, 1000);
    report(5, 1000);
    report(9, 1000);
    report(10, 1000);
    report(19, 1000);

    expect(sent.map((one) => one.percent)).toEqual([0, 1]);
    expect(sent.map((one) => one.received)).toEqual([0, 10]);
  });

  it('lets a report through after 500 ms even inside the same percent', () => {
    const { sent, report, at } = setup();
    report(10, 1000);
    at(499);
    report(11, 1000);
    at(500);
    report(12, 1000);

    expect(sent.map((one) => one.received)).toEqual([10, 12]);
  });

  it('caps the percent at 100 and sends the end', () => {
    const { sent, report } = setup();
    report(990, 1000);
    report(1000, 1000);

    expect(sent.at(-1)).toEqual({ received: 1000, total: 1000, percent: 100 });
  });

  it('does nothing without a sink', () => {
    const report = throttleDownloadProgress(undefined, () => 0);
    expect(report).toBeTypeOf('function');
    // a report that throws fails the test here
    report(1, 2);
  });
});
