import { describe, expect, it } from 'vitest';

import { isLoopbackHost } from './host.ts';

describe('isLoopbackHost', () => {
  it.each(['localhost', 'LOCALHOST', '127.0.0.1', '127.1.2.3', '::1', '[::1]'])(
    '%s is this PC',
    (host) => {
      expect(isLoopbackHost(host)).toBe(true);
    },
  );

  it.each([
    '',
    '192.168.1.5',
    '10.0.0.2',
    'pc.local',
    'localhost.example.com',
    '1127.0.0.1',
    '127.0.0',
  ])('%s is not', (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});
