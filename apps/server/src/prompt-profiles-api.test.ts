import { safe } from '@orpc/client';
import { describe, expect, it } from 'vitest';

import { waitFor } from '@onart/contracts/testing';

import { systemOf, usePromptStudio } from './testing/prompt-studio.ts';

import type { PromptClient } from './testing/prompt-studio.ts';
import type { StudioEvent } from '@onart/contracts';

const { start } = usePromptStudio();

const ANSWER = '<positive>A red fox in fresh snow at dawn.</positive><negative>blur</negative>';
const MASCOT = 'prp_mmmmmmmmmm' as const;
const PRIVATE = 'prp_pppppppppp' as const;

describe('the prompt profiles', () => {
  it('a project’s calls read the profile of its workspace, a profile deleted sends its workspaces to standard, and the area kinds’ texts and routes are the profile’s', async () => {
    const { fake, lead: client } = await start({ answer: ANSWER, models: ['m'] }, { model: 'm' });
    const a = await client.workspaces.add({ name: 'A' });
    const b = await client.workspaces.add({ name: 'B' });
    const projects = await client.projects.list();
    const projectIn = (workspaceId: string) => {
      const found = projects.find((project) => project.workspaceId === workspaceId);
      if (found === undefined) {
        throw new Error('a new workspace holds a project');
      }
      return found.id;
    };
    await client.settings.set({ prompts: { profiles: { standard: { edit: 'Standard.' } } } });
    const made = await client.settings.set({
      prompts: {
        profiles: {
          [MASCOT]: {
            copyOf: 'standard',
            name: 'Mascot',
            edit: 'Mascot edit.',
            areaFix: 'Mascot fix.',
            routes: { edit: true },
            createPictures: false,
          },
        },
        assign: { [a.id]: MASCOT },
      },
    });
    expect(made.prompts).toEqual({
      profiles: {
        standard: { edit: 'Standard.' },
        [MASCOT]: {
          name: 'Mascot',
          edit: 'Mascot edit.',
          areaFix: 'Mascot fix.',
          routes: { edit: true },
          createPictures: false,
        },
      },
      assign: { [a.id]: MASCOT },
    });
    expect(await client.settings.prompts({ workspace: a.id })).toMatchObject({
      profile: MASCOT,
      texts: { areaFix: { text: 'Mascot fix.', source: 'departure' } },
      pictures: { createPictures: false, editPictures: true },
      routes: { remove: false, edit: true, detail: true },
      usedBy: [a.id],
    });

    await client.prompt.correct({ positive: 'a fox', projectId: projectIn(a.id), language: 'uk' });
    await client.prompt.correct({ positive: 'a fox', projectId: projectIn(b.id), language: 'uk' });
    await client.prompt.correct({ positive: 'a fox', language: 'uk' });
    expect([0, 1, 2].map((call) => systemOf(fake, call).includes('Mascot edit.'))).toEqual([
      true,
      false,
      false,
    ]);
    expect(systemOf(fake, 1)).toContain('\n\nStandard.\n\n');

    // a workspace can only use a profile the file holds
    expect(
      (await safe(client.settings.set({ prompts: { assign: { [b.id]: PRIVATE } } }))).error,
    ).toMatchObject({ code: 'INVALID_INPUT' });

    // deleting the profile moves its workspaces to standard; standard is never deleted
    const deleted = await client.settings.set({ prompts: { profiles: { [MASCOT]: null } } });
    expect(deleted.prompts).toEqual({ profiles: { standard: { edit: 'Standard.' } } });
    expect((await client.settings.prompts({ workspace: a.id })).profile).toBe('standard');
    expect(
      (await safe(client.settings.set({ prompts: { profiles: { standard: null } } }))).error,
    ).toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('a workspace deleted leaves the mapping and keeps its profile, and the anonymous session’s calls take the profile kept under "anonymous"', async () => {
    const { fake, lead: client } = await start({ answer: ANSWER, models: ['m'] }, { model: 'm' });
    const a = await client.workspaces.add({ name: 'A' });
    await client.settings.set({
      prompts: {
        profiles: { [MASCOT]: { name: 'Mascot', create: 'Mascot create.' } },
        assign: { [a.id]: MASCOT },
      },
    });
    await client.workspaces.delete({ id: a.id });
    expect((await client.settings.get()).prompts).toEqual({
      profiles: { [MASCOT]: { name: 'Mascot', create: 'Mascot create.' } },
    });

    const live = await client.anonymous.start();
    await client.settings.set({
      prompts: {
        profiles: { [PRIVATE]: { name: 'Session', edit: 'Session text.' } },
        assign: { anonymous: PRIVATE },
      },
    });
    await client.prompt.correct({ positive: 'a fox', projectId: live.projectId });
    expect(systemOf(fake, 0)).toContain('Session text.');
  });
});

describe('the anonymous session’s profile', () => {
  it("does not exist for an agent, which reads and sets nothing of it, and it is left out of what it reads; the user's client reads and sets it", async () => {
    const { client, lead } = await start({ models: ['m'] }, { model: 'm' });
    await lead.settings.set({
      prompts: {
        profiles: { [PRIVATE]: { name: 'Session', describe: 'Private words.' } },
        assign: { anonymous: PRIVATE },
      },
    });

    // for an agent the mapping of the session does not exist: each call is answered as one that names a key nobody has, the key echoed as written
    const read = (workspace: string) => safe(client.settings.prompts({ workspace } as never));
    const write = (key: string) =>
      safe(client.settings.set({ prompts: { assign: { [key]: 'standard' } } } as never));
    const [readAnon, readNope, writeAnon, writeNope] = [
      await read('anonymous'),
      await read('nope'),
      await write('anonymous'),
      await write('nope'),
    ];
    expect(readAnon.error).toMatchObject({ code: 'INVALID_INPUT' });
    expect(readAnon.error).toEqual(readNope.error);
    expect(writeAnon.error).toMatchObject({ code: 'INVALID_INPUT' });
    expect(JSON.stringify(writeAnon.error)).toBe(
      JSON.stringify(writeNope.error).replaceAll('nope', 'anonymous'),
    );
    expect(JSON.stringify([readAnon.error, writeAnon.error])).not.toContain('session');
    expect((await lead.settings.get()).prompts?.assign?.anonymous).toBe(PRIVATE);
    expect((await client.settings.get()).prompts).toEqual({});

    expect((await lead.settings.prompts({ workspace: 'anonymous' })).texts.describe).toEqual({
      text: 'Private words.',
      source: 'departure',
    });
    expect((await lead.settings.prompts({ workspace: 'anonymous' })).usedBy).toEqual(['anonymous']);
    expect((await client.settings.prompts({ profile: PRIVATE })).usedBy).toEqual([]);
  });

  it('is carried by the settings.changed event to the user and not to an agent that follows events', async () => {
    const { client, lead } = await start({ models: ['m'] }, { model: 'm' });
    const follow = (who: PromptClient) => {
      const control = new AbortController();
      const seen: StudioEvent[] = [];
      const opened = (async () => {
        for await (const event of await who.events(undefined, {
          lastEventId: '0',
          signal: control.signal,
        })) {
          seen.push(event);
        }
      })();
      return {
        settings: () =>
          seen.flatMap((event) => (event.type === 'settings.changed' ? [event.data] : [])),
        stop: async () => {
          control.abort();
          await opened.catch(() => undefined); // an aborted stream ends with its abort: nothing is lost by that
        },
      };
    };
    const agent = follow(client);
    const own = follow(lead);

    await lead.settings.set({
      prompts: {
        profiles: { [PRIVATE]: { name: 'Session', describe: 'Private words.' } },
        assign: { anonymous: PRIVATE },
      },
    });
    await waitFor(() => agent.settings().length > 0 && own.settings().length > 0, 'the events');
    await Promise.all([agent.stop(), own.stop()]);

    expect(agent.settings().map((settings) => settings.prompts)).toEqual([{}]);
    expect(own.settings().at(-1)?.prompts?.assign?.anonymous).toBe(PRIVATE);
  });
});
