/**
 * The presets of the network the world's PC is on: a network the studio was used on, one it never was, one that cannot be read.
 * Each moves the PC and lets the watch look, as the 15 s checks and the 5-minute re-read would; the access switch, the notice
 * and the door are then what the studio really makes of them. With a password set the watch reads again only when the PC's
 * addresses change, which a world does not move: there a preset changes nothing the studio shows.
 */
import { waitFor } from '@onart/contracts/testing';
import { EMPTY_LOOKS } from '@onart/core';

import { countOf } from './query-count.ts';
import { CAFE_NETWORK, HOME_NETWORK } from './world-network.ts';

import type { Preset } from './presets.ts';
import type { World } from './world.ts';

/** The most looks a preset may ask for. */
const LOOKS_MAX = 20;

/** What the studio makes of the network after the looks. */
const stand = async (world: World, looks: number) => {
  const { network, networkInForce } = await world.client.settings.get();
  return {
    looks,
    access: network.lan,
    open: networkInForce.lan,
    notice: networkInForce.notice ?? null,
    ...(await world.network.facts()),
  };
};

/** Puts the https door's port in another program's hand (or frees it) and turns access off and on, so the door tries to open again. */
const holdingHttps = (about: string, held: boolean): Preset => ({
  about: `${about}; turns access off and on again when it is on; answers the https problem and the addresses`,
  run: async (world) => {
    world.network.door.hold(held);
    const { network } = await world.client.settings.get();
    if (network.lan) {
      await world.client.settings.set({ network: { lan: false } });
      await waitFor(
        async () => !(await world.client.settings.get()).networkInForce.lan,
        'access to go off',
      );
      await world.client.settings.set({ network: { lan: true } });
      await waitFor(async () => {
        const { networkInForce } = await world.client.settings.get();
        return networkInForce.lan || networkInForce.httpsProblem !== undefined;
      }, 'the https door to open or to say why not');
    }
    const { networkInForce } = await world.client.settings.get();
    return {
      httpsProblem: networkInForce.httpsProblem ?? null,
      phoneUrls: networkInForce.phoneUrls,
    };
  },
});

/** A preset that sets the PC up with `put`, lets the watch look `looks` times (or `?looks=N`) and answers where the studio stands. */
const looking = (
  about: string,
  looks: number,
  put: (world: World, query: URLSearchParams) => Promise<void>,
): Preset => ({
  about: `${about}; \`?looks=N\` sets the looks of the watch (default ${String(looks)}); answers the access switch, the notice and the door`,
  run: async (world, query) => {
    const asked = countOf(query, 'looks', looks, { max: LOOKS_MAX });
    await put(world, query);
    await world.network.look(asked);
    return stand(world, asked);
  },
});

/** The presets of this file (spread into `PRESETS`). */
export const NETWORK_PRESETS: Readonly<Record<string, Preset>> = {
  'network/known': looking(
    'the PC is on Home, a network the studio was used on: access on stays on, a notice that stands ends',
    1,
    async (world) => {
      await world.network.record(HOME_NETWORK, true);
      world.network.failing(false);
      world.network.moveTo(HOME_NETWORK);
    },
  ),
  'network/unknown': looking(
    'the PC is on Cafe, a network the studio was never used on: access on with no password goes off with a notice that names Cafe; access turned on while the network could not be read learns Cafe instead and stays on',
    1,
    async (world) => {
      await world.network.record(CAFE_NETWORK, false);
      world.network.failing(false);
      world.network.moveTo(CAFE_NETWORK);
    },
  ),
  'network/https-busy': holdingHttps(
    'another program holds the https port: access turned on serves no device and says why',
    true,
  ),
  'network/https-free': holdingHttps('the https port is free again', false),
  'network/unread': looking(
    'the PC shows no gateway (a VPN, a tether; `?by=failure`: the read fails instead): after the bounded looks, access on with no password goes off with a notice that names no network; access turned on meanwhile learns the first network read (`network/known`, `network/unknown`)',
    EMPTY_LOOKS,
    (world, query) => {
      const failure = query.get('by') === 'failure';
      world.network.failing(failure);
      if (!failure) {
        world.network.moveTo(undefined);
      }
      return Promise.resolve();
    },
  ),
};
