import { describe, expect, it } from 'vitest';

import { ATTACH_POLL_MS, ATTACH_TIMEOUT_MS, attachStudio } from './attach-only.ts';
import { createStudioEndpoint } from './studio-endpoint.ts';
import { FAKE_BUILD_ID, fakeHealth, healthOf } from './testing/fakes.ts';
import { fakeClock } from './testing/fakes-clock.ts';

const CONFIG = { dataDir: 'E:\\x', port: 9271, buildId: FAKE_BUILD_ID };

describe('attachStudio', () => {
  it('attaches at once to a studio that answers', async () => {
    const health = fakeHealth();
    const clock = fakeClock();
    expect(await attachStudio({ health, clock }, CONFIG)).toEqual({
      kind: 'ready',
      attached: true,
      port: 9271,
    });
    expect(health.checks).toBe(1);
  });

  it('tells the endpoint the port', async () => {
    const endpoint = createStudioEndpoint(9240);
    await attachStudio({ health: fakeHealth(), clock: fakeClock() }, { ...CONFIG, endpoint });
    expect(endpoint.port()).toBe(9271);
  });

  it('polls until the world answers', async () => {
    const clock = fakeClock();
    let polls = 0;
    const health = {
      check: () => {
        polls += 1;
        return Promise.resolve(polls >= 4 ? healthOf() : undefined);
      },
    };
    const start = clock.now();
    expect((await attachStudio({ health, clock }, CONFIG)).kind).toBe('ready');
    expect(polls).toBe(4);
    expect(clock.now() - start).toBe(3 * ATTACH_POLL_MS);
  });

  it('gives up with a failed problem after the timeout, never starting anything', async () => {
    const health = fakeHealth();
    const clock = fakeClock();
    health.answer = undefined;
    const start = clock.now();
    const result = await attachStudio({ health, clock }, CONFIG, 5000);
    expect(result).toMatchObject({
      kind: 'problem',
      problem: { kind: 'failed', message: expect.stringContaining('within 5 s') as string },
    });
    expect(clock.now() - start).toBeGreaterThanOrEqual(5000);
    expect(ATTACH_TIMEOUT_MS).toBe(30_000);
  });

  it('judges the build like the lifecycle does', async () => {
    const health = fakeHealth();
    health.answer = healthOf('dev');
    const ports = { health, clock: fakeClock() };
    expect((await attachStudio(ports, CONFIG)).kind).toBe('problem');
    expect((await attachStudio(ports, { ...CONFIG, acceptDevBuild: true })).kind).toBe('ready');
  });
});
