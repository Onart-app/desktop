/**
 * Frame history on a studio started on port 0 with its own data dir and the stub engine: an edit made `asVersion`
 * and a post-processing run join their base's card, `frames.versions` reads the card, `frames.setMain` passes the main, and the
 * user's marks and the events follow.
 */
import { CLIENT_HEADER, SubmitResultSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { edit, ended, generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor, eventsOf } from './testing/studio-world.ts';

import type { Frame } from '@onart/contracts';

const world = useProjectsWorld();

describe('an edit and a post-processing run as versions of a card', () => {
  it('files the edit in its base’s card as the main, reads the history and passes the main back with the user’s marks', async () => {
    const { studio, client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: `${world.base}\\one` });
    const [base] = await generate(client, project, [1]);
    if (base === undefined) {
      throw new Error('the stub made no frame');
    }
    await client.frames.vote({ ids: [base.id], vote: 'like' });
    await client.frames.comment({ id: base.id, comment: 'keep' });

    const { result, version } = await edit(client, project, base, { asVersion: true });

    if (version === undefined) {
      throw new Error('the edit made no frame');
    }
    expect(version).toMatchObject({
      cardId: base.id,
      parentId: base.id,
      vote: 'like',
      comment: 'keep',
    });
    expect(version).not.toHaveProperty('main');
    const job = await client.jobs.get({ id: result.jobIds[0] ?? 'job_0000000000' });
    expect(job.cardId).toBe(base.id);
    // one tile per card: the gallery lists the main; the history lists both, oldest first
    expect(
      (await client.frames.list({ projectId: project.id })).items.map((one) => one.id),
    ).toEqual([version.id]);
    expect(
      (await client.frames.list({ projectId: project.id, versions: 'all' })).items.map(
        (one) => one.id,
      ),
    ).toEqual([version.id, base.id]);
    const history = await client.frames.versions({ id: version.id });
    expect(history.cardId).toBe(base.id);
    expect(history.items.map((one) => [one.id, one.main])).toEqual([
      [base.id, false],
      [version.id, undefined],
    ]);
    const created = eventsOf(studio, 'frame.created').at(-1)?.data as Frame;
    expect(created).toMatchObject({
      id: version.id,
      cardId: base.id,
      vote: 'like',
      versionCount: 2,
    });

    const shown = await client.frames.setMain({ id: base.id });

    expect(shown).toMatchObject({ id: base.id, versionCount: 2, vote: 'like', comment: 'keep' });
    expect(await client.frames.get({ id: version.id })).toMatchObject({ main: false });
    expect(eventsOf(studio, 'frame.mainChanged').at(-1)?.data).toMatchObject({
      cardId: base.id,
      previousId: version.id,
      main: { id: base.id },
    });
    // the same edit asked again is answered by the version he already has, and it is the main again
    const again = await edit(client, project, base, { asVersion: true });
    expect(again.result.cached).toEqual([{ jobId: again.result.jobIds[0], frameId: version.id }]);
    expect(await client.frames.get({ id: version.id })).not.toHaveProperty('main');
    // without the flag an edit is a card of its own
    const own = await edit(client, project, base, { seed: 78 });
    expect(own.version).not.toHaveProperty('cardId');
  });

  it('makes every post-processing run a version, and keeps an agent’s edit of the user’s frame in the history', async () => {
    const { client, studio } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: `${world.base}\\one` });
    const [base] = await generate(client, project, [1]);
    if (base === undefined) {
      throw new Error('the stub made no frame');
    }

    const pp = SubmitResultSchema.parse(
      await client.postprocess.run({ kind: 'upscale-2048', frameId: base.id }),
    );
    await ended(client, pp.turnId, 1);
    const [child] = (await client.frames.list({ turnId: pp.turnId })).items;
    expect(child).toMatchObject({ cardId: base.id, parentId: base.id });
    expect((await client.jobs.get({ id: pp.jobIds[0] ?? 'job_0000000000' })).cardId).toBe(base.id);

    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const waiting = await edit(agent, project, base, { asVersion: true, author: 'agent:fern' });
    expect(waiting.version).toMatchObject({ cardId: base.id, main: false });
    expect(await client.frames.get({ id: child?.id ?? base.id })).not.toHaveProperty('main');

    // the user's card keeps his picture: an agent cannot take its main, the user can
    const refused = await refusalOf(
      agent.frames.setMain({ id: waiting.version?.id ?? base.id, author: 'agent:fern' }),
    );
    expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'user-card' } });
    // an agent that names no author is stamped with its client, so it is no more the user than the one that names itself
    const unnamed = await refusalOf(agent.frames.setMain({ id: waiting.version?.id ?? base.id }));
    expect(unnamed).toMatchObject({ code: 'CONFLICT', data: { reason: 'user-card' } });
    expect(await client.frames.setMain({ id: waiting.version?.id ?? base.id })).toMatchObject({
      id: waiting.version?.id,
    });
  });
});
