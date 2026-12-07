import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

describe('onart https-check', () => {
  it('prints https.status as it is and names the page to open on the device', async () => {
    const status = {
      on: true,
      port: 9244,
      problem: null,
      urls: ['https://192.168.1.20:9244/check'],
      root: { fingerprint: `${'AA:'.repeat(31)}AA`, notAfter: '2036-11-14T10:00:00.000Z' },
      checks: [],
    };
    const url = await fakeStudio(studioRoutes({ '/rpc/https/status': () => status }));

    const { exitCode, json, stderr } = await gen(['https-check'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toEqual(status);
    expect(stderr).toContain('https://192.168.1.20:9244/check');
  });
});
