import { AGENT_HEADER, CALL_HEADER, CLIENT_HEADER, parseCallHeader } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, seen, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME, PROJECT, SUBMITTED, THREAD, job } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

/** The routes of `onart run --wait`, `onart jobs`, `onart project add`. */
const studio = (jobs: (call: number) => unknown = () => [job()]) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/projects/add': () => PROJECT,
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/frames/get': () => FRAME,
    }),
  );

/** The identity headers of the requests the studio saw, per request. */
const headersSeen = () =>
  seen.map((request) => ({
    client: request.headers[CLIENT_HEADER] as string | undefined,
    agent: request.headers[AGENT_HEADER] as string | undefined,
    call: request.headers[CALL_HEADER] as string | undefined,
  }));

describe('the identity headers of onart', () => {
  it('sends the same call id on every request of a polling --wait, with the author and the command', async () => {
    const url = await studio((call) => (call < 3 ? [job({ state: 'running' })] : [job()]));
    const { exitCode } = await gen(
      ['run', '--project', 'demo', '--prompt', 'a coin', '--author', 'agent:fern', '--wait'],
      { ONART_URL: url },
    );
    expect(exitCode).toBe(0);
    const requests = headersSeen();
    expect(requests.length).toBeGreaterThan(4);
    const calls = new Set(requests.map((one) => one.call));
    expect(calls.size).toBe(1);
    const header = parseCallHeader([...calls][0]);
    expect(header).toMatchObject({ channel: 'cli', action: 'run' });
    expect(header?.uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect(requests.every((one) => one.client === 'cli' && one.agent === 'agent:fern')).toBe(true);
  });

  it('names a subcommand by its path, sends no agent when the command has no author, and uses a new id per run', async () => {
    const url = await studio();
    await gen(['project', 'add', 'demo', '--root', 'E:\\out'], { ONART_URL: url });
    const added = headersSeen();
    await gen(['jobs'], { ONART_URL: url });
    const listed = headersSeen().slice(added.length);
    const [first, second] = [parseCallHeader(added[0]?.call), parseCallHeader(listed[0]?.call)];
    expect(first).toMatchObject({ channel: 'cli', action: 'project.add' });
    expect(second).toMatchObject({ channel: 'cli', action: 'jobs' });
    expect(first?.uuid).not.toBe(second?.uuid);
    expect([...added, ...listed].map((one) => one.agent)).not.toContain('agent:cli');
    expect(added.every((one) => one.agent === undefined)).toBe(true);
  });

  it('sends the author as given, user included', async () => {
    const url = await studio();
    await gen(['run', '--project', 'demo', '--prompt', 'a coin', '--author', 'user'], {
      ONART_URL: url,
    });
    expect(headersSeen().every((one) => one.agent === 'user')).toBe(true);
  });

  it('does not gate a command: onart runs with no look at the MCP switch', async () => {
    const url = await studio();
    const { exitCode } = await gen(['jobs'], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(seen.some((request) => request.url?.startsWith('/rpc/agent') === true)).toBe(false);
  });
});
