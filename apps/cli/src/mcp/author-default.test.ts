import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, inputsOf, stopFakeStudio, studioRoutes } from '../testing/fake-studio.ts';
import { FRAME, PROJECT, SUBMITTED, THREAD } from '../testing/fixtures.ts';
import { testTool } from './testing/tool-context.ts';
import { onartTool } from './tools/onart.ts';

afterEach(stopFakeStudio);

/** Every command that signs an act when `--author` is absent, with the procedure its act reaches. */
const SIGNING: readonly (readonly [command: string, route: string])[] = [
  ['project delete demo', '/rpc/projects/delete'],
  [`frames main ${FRAME.id}`, '/rpc/frames/setMain'],
  [`frames detach ${FRAME.id}`, '/rpc/frames/detach'],
  [`frames vote ${FRAME.id} like`, '/rpc/frames/vote'],
  [`frames comment ${FRAME.id} hello`, '/rpc/frames/comment'],
  [`frames trash ${FRAME.id}`, '/rpc/frames/trash'],
  [`frames move ${FRAME.id} --project demo`, '/rpc/frames/move'],
  [`pp cutout ${FRAME.id}`, '/rpc/postprocess/run'],
  ['post --project demo --message hello', '/rpc/turns/post'],
  ['run --project demo --prompt "a coin"', '/rpc/generate/submit'],
];

describe('the default author through the onart tool', () => {
  it('signs every author-sending command with the MCP client’s author, none with agent:cli', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () => SUBMITTED,
        '/rpc/frames/get': () => FRAME,
      }),
    );
    const { tool } = testTool(url);

    for (const [command, route] of SIGNING) {
      await onartTool.run({ command }, tool);
      const sent = inputsOf(route) as { author?: string }[];
      expect(sent, command).toHaveLength(1);
      expect(sent[0]?.author, command).toBe(tool.author);
    }
  });
});
