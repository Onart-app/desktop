import { readFileSync } from 'node:fs';

import { FrameSchema, FrameSidecarSchema, SubmitResultSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { ended, generate, useProjectsWorld } from './testing/projects-world.ts';

const world = useProjectsWorld();

describe('named image inputs through generate.submit (stub engine, no GPU)', () => {
  it("stages a frame as the guided mode's control picture: another key, the picture's hash in the sidecar, and a missing one is refused", async () => {
    const { client } = await world.start();
    const [project] = await client.projects.list();
    if (project === undefined) {
      throw new Error('no sandbox project');
    }
    const [base] = await generate(client, project, [701]);
    if (base === undefined) {
      throw new Error('no base frame');
    }
    const guided = {
      projectId: project.id,
      threadId: base.threadId,
      model: 'stub',
      mode: 'guided',
      prompt: 'a coin',
      profile: 'sketch',
      seeds: [701],
    };

    const result = SubmitResultSchema.parse(
      await client.generate.submit({ ...guided, images: { control: [base.id] } }),
    );
    await ended(client, result.turnId, 1);
    const [made] = (await client.frames.list({ turnId: result.turnId })).items;

    expect(made?.key).not.toBe(base.key);
    const picture = (path: string) =>
      FrameSidecarSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
    expect(picture(FrameSchema.parse(made).files.sidecar.win)).toMatchObject({
      images: { control: [picture(base.files.sidecar.win).imageSha256] },
    });
    await expect(client.generate.submit(guided)).rejects.toThrow();
  });
});
