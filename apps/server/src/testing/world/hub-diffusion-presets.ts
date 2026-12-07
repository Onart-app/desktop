/**
 * The install of a Hugging Face checkpoint in the `hub-diffusion` scene: the Pocket finetune, whose files the fake serves whole. `hub-diffusion/hold-install`
 * presses «Встановити» on it and holds its file at about 40 %; `hub-diffusion/finish-install` lets it through.
 */
import { waitFor } from '@onart/contracts/testing';

import { POCKET_FILE, POCKET_REPO } from './hub-diffusion-scene.ts';

import type { Preset } from './presets.ts';
import type { World } from './world.ts';

const KEY = `${POCKET_REPO}/${POCKET_FILE}`;

/** The Pocket finetune's row as the catalog lists it. */
const rowOf = async (client: World['client']) =>
  (await client.models.catalog({ filters: { memory: 'all' } })).items.find(
    (item) => item.hub?.repo === POCKET_REPO || item.card === POCKET_REPO,
  );

/** The presets of the install, by name. */
export const HUB_DIFFUSION_PRESETS: Readonly<Record<string, Preset>> = {
  'hub-diffusion/hold-install': {
    about:
      'press «Встановити» on the Pocket finetune of the `hub-diffusion` scene and hold its file at about 40 %; answers the model id',
    run: async (world) => {
      world.switches.heldLoras.add(KEY);
      const hub = (await rowOf(world.client))?.hub;
      if (hub?.revision === undefined) {
        throw new Error('the Pocket finetune is not listed: run the scene `hub-diffusion` first');
      }
      const { id } = await world.client.models.install({
        repo: hub.repo,
        revision: hub.revision,
      });
      await waitFor(
        async () =>
          (await world.client.models.files({ models: [id] }))[0]?.files.some(
            (file) => (file.download?.percent ?? 0) >= 30,
          ) === true,
        'the install to reach 30 %',
      );
      return { id };
    },
  },
  'hub-diffusion/finish-install': {
    about:
      'let the held install of the Pocket finetune through: the stopped file is queued again and lands whole; answers the model id',
    run: async (world) => {
      world.switches.heldLoras.delete(KEY);
      const row = await rowOf(world.client);
      if (row === undefined) {
        throw new Error('the Pocket finetune is not listed: run the scene `hub-diffusion` first');
      }
      await world.client.models.cancelDownload({ target: row.id });
      const { revision, repo } = row.hub ?? { repo: POCKET_REPO, revision: undefined };
      if (revision !== undefined) {
        await world.client.models.install({ repo, revision });
      } else {
        await world.client.models.download({ targets: [row.id] });
      }
      await waitFor(
        async () => (await world.client.models.list()).some((model) => model.id === row.id),
        'the Pocket finetune to land',
      );
      return { id: row.id };
    },
  },
};
