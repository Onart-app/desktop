/**
 * `looks.materialIcons` and `GET /looks/material/<name>.svg`, over a studio on port 0 with its own data dir and a fake Google
 * (never the real network): what the studio fetches, what it refuses to, and what it keeps for when it is offline.
 */
import { MAIN_WORKSPACE_ID, readMaterialGlyph } from '@onart/contracts';
import { makeFakeMaterialSource } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';

import { useProjectsWorld } from './testing/projects-world.ts';

const world = useProjectsWorld();

const ICONS = [
  { name: 'flight', tags: ['plane'], categories: ['Transit'] },
  { name: 'rocket', tags: ['space'], categories: [] },
];

const start = async () => {
  const google = makeFakeMaterialSource(ICONS, {
    flight: { outline: 'M10 10L20 10', fill: 'M0 0L10 10' },
  });
  const { studio, client } = await world.start(undefined, { material: google });
  return { google, client, get: (path: string) => fetch(`${studio.url}${path}`) };
};

describe('Material icons', () => {
  it('lists the set, draws a glyph of it once and keeps it for the offline studio', async () => {
    const { google, client, get } = await start();
    expect((await client.looks.materialIcons()).map((icon) => icon.name)).toEqual([
      'flight',
      'rocket',
    ]);

    const answer = await get('/looks/material/flight.svg');
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toBe('image/svg+xml');
    expect(readMaterialGlyph(await answer.text())).toEqual({
      outline: 'M10 10L20 10',
      fill: 'M0 0L10 10',
    });

    google.offline(true);
    expect((await client.looks.materialIcons()).length).toBe(2);
    expect((await get('/looks/material/flight.svg')).status).toBe(200);
    // a glyph the list holds but nothing kept: Google is out of reach
    expect((await get('/looks/material/rocket.svg')).status).toBe(503);
    expect(google.glyphCalls()).toEqual(['flight', 'rocket']);
  });

  it('answers 404 and fetches nothing for a name the list does not hold, and 400 for a name that is none', async () => {
    const { google, client, get } = await start();
    await client.looks.materialIcons();
    expect((await get('/looks/material/teleport.svg')).status).toBe(404);
    expect((await get('/looks/material/Bad%20Name.svg')).status).toBe(400);
    expect((await get('/looks/material/flight')).status).toBe(400);
    expect(google.glyphCalls()).toEqual([]);
  });

  it('keeps a Material icon as a workspace look, as the project’s own are kept', async () => {
    const { client } = await start();
    const look = await client.workspaces.setLook({
      id: MAIN_WORKSPACE_ID,
      icon: 'material:flight',
    });
    expect(look.icon).toBe('material:flight');
    expect((await client.workspaces.list())[0]?.icon).toBe('material:flight');
  });
});
