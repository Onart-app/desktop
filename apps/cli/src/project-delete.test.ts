import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { PROJECT } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart project delete | undelete', () => {
  it('sends the project to the trash by its slug, never for good, and says how to bring it back', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/projects/delete': () => ({
          id: PROJECT.id,
          frames: 0,
          assets: 0,
          trashed: ['frm_0123456789'],
        }),
      }),
    );

    const { exitCode, json, stderr } = await gen(['project', 'delete', 'demo'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toEqual({ id: PROJECT.id, slug: 'demo', trashed: ['frm_0123456789'] });
    expect(stderr).toContain(`onart project undelete ${PROJECT.id}`);
    expect(inputsOf('/rpc/projects/delete')).toEqual([{ id: PROJECT.id, author: 'agent:cli' }]);
  });

  it('brings a project back by its id, refusing a slug before any call', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/projects/undelete': () => PROJECT }));

    const back = await gen(['project', 'undelete', PROJECT.id], { ONART_URL: url });
    const refused = await gen(['project', 'undelete', 'demo'], { ONART_URL: url });

    expect(back.exitCode).toBe(0);
    expect(back.json).toMatchObject({ slug: 'demo' });
    expect(refused.exitCode).toBe(1);
    expect(inputsOf('/rpc/projects/undelete')).toEqual([{ id: PROJECT.id }]);
  });

  it('passes the studio refusal on', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/projects/delete': () => appError('CONFLICT', 409, 'A job of "demo" is waiting'),
      }),
    );

    const { exitCode, json } = await gen(['project', 'delete', 'demo'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'CONFLICT' } });
  });
});
