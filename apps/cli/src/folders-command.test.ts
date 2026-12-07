import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const moving = {
  state: 'moving',
  kind: 'models',
  from: 'E:\\Models',
  to: 'F:\\Models',
  phase: 'copying',
  files: 2,
  filesDone: 0,
  bytes: 10,
  bytesDone: 0,
  cancellable: true,
};

describe('onart folders move', () => {
  it('asks for the move only with the user’s word, and --use only writes the setting', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/folders/move': () => moving,
        '/rpc/settings/set': () => ({
          llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: false, temperature: 0.4 },
          network: { allowedHosts: [], lan: true, port: 9240 },
          paths: {},
          devices: { textEncoder: {} },
          models: { variants: {} },
        }),
      }),
    );
    const env = { ONART_URL: url };

    const unsaid = await gen(['folders', 'move', 'models', 'F:\\Models', '--move'], env);
    expect(unsaid.exitCode).not.toBe(0);
    const unchosen = await gen(['folders', 'move', 'models', 'F:\\Models'], env);
    expect(unchosen.exitCode).not.toBe(0);
    expect(inputsOf('/rpc/folders/move')).toEqual([]);

    const moved = await gen(['folders', 'move', 'models', 'F:\\Models', '--move', '--yes'], env);
    expect(moved.exitCode).toBe(0);
    expect(inputsOf('/rpc/folders/move')).toEqual([{ kind: 'models', to: 'F:\\Models' }]);

    const used = await gen(['folders', 'move', 'engine', 'F:\\Engine\\comfy', '--use'], env);
    expect(used.exitCode).toBe(0);
    expect(inputsOf('/rpc/settings/set')).toEqual([{ paths: { engine: 'F:\\Engine\\comfy' } }]);
  });
});
