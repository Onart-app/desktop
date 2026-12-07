import { AppError, DEFAULT_PROJECT_NAME, MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  MEMORY_PLACE,
  makeFixedClock,
  makeMemoryActivity,
  makeMemoryEventBus,
  makeMemoryProjects,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeOutputRootPolicy } from '../domain/output-root-policy.ts';
import { makeAddProject } from './add-project.ts';
import { makeEnsureSandboxProject } from './ensure-sandbox-project.ts';
import { makeListProjects } from './list-projects.ts';

const outputRootPolicy = makeOutputRootPolicy({
  drives: ['C:'],
  folders: [
    { path: 'F:\\Shared\\models', what: 'a model folder' },
    { path: 'E:\\MyStudio\\engines', what: "the engine's folder" },
    { path: 'E:\\MyStudio\\data\\logs', what: 'a studio service folder' },
  ],
});

const setup = () => {
  const projects = makeMemoryProjects();
  const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const deps = {
    projects,
    workspaces: makeMemoryWorkspaces(),
    ids: makeSequentialIds(),
    clock,
    bus,
    outputRootPolicy,
    ...MEMORY_PLACE,
    activity: makeMemoryActivity(),
  };
  return {
    projects,
    bus,
    add: makeAddProject(deps),
    list: makeListProjects(deps),
    sandbox: makeEnsureSandboxProject({ ...deps, root: 'E:\\MyStudio\\data\\projects\\sandbox' }),
  };
};

describe('projects', () => {
  it('adds a project with a path pair, the slug as default name, and lists it', async () => {
    const { add, list } = setup();

    const project = await add({ slug: 'fern', outputRoot: 'E:\\fern new art\\out' });

    expect(project).toEqual({
      id: 'prj_0000000001',
      slug: 'fern',
      name: 'fern',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: { win: 'E:\\fern new art\\out', wsl: '/mnt/e/fern new art/out' },
      createdAt: '2026-10-16T12:00:00.000Z',
    });
    const named = await add({
      slug: 'other',
      name: 'Other',
      outputRoot: 'D:/x',
      defaultModel: 'qwen-image-2.1',
    });
    expect(named).toMatchObject({ name: 'Other', defaultModel: 'qwen-image-2.1' });
    expect(named.outputRoot.win).toBe('D:\\x');
    // the project added last is first (creation only sets the base place)
    expect(await list()).toEqual([
      { ...named, activeAt: named.createdAt, frames: 0 },
      { ...project, activeAt: project.createdAt, frames: 0 },
    ]);
  });

  it('publishes project.created for an added project, not for a refused one or the sandbox', async () => {
    const { add, bus, sandbox } = setup();
    await sandbox();

    const project = await add({ slug: 'fern', outputRoot: 'E:\\a' });
    await expect(add({ slug: 'fern', outputRoot: 'E:\\b' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(add({ slug: 'bad', outputRoot: 'C:\\x' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });

    expect(bus.events).toEqual([
      {
        id: 1,
        type: 'project.created',
        at: '2026-10-16T12:00:00.000Z',
        data: project,
      },
    ]);
  });

  it('refuses a name another project has, in any letter case, as rename does', async () => {
    const { add, list, bus, sandbox } = setup();
    await sandbox();
    await add({ slug: 'banner', name: 'Banner', outputRoot: 'E:\\a' });
    const before = bus.events.length;

    for (const name of ['Banner', 'banner', ' BANNER ', DEFAULT_PROJECT_NAME.toUpperCase()]) {
      await expect(add({ slug: 'second', name, outputRoot: 'E:\\b' })).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'name-taken' },
      });
    }
    // a name that defaults to the slug is judged too
    await expect(add({ slug: 'banner2', outputRoot: 'E:\\c' })).resolves.toMatchObject({
      name: 'banner2',
    });
    await expect(
      add({ slug: 'other', name: 'BANNER2', outputRoot: 'E:\\d' }),
    ).rejects.toMatchObject({
      details: { reason: 'name-taken' },
    });

    expect((await list()).map((entry) => entry.name).sort()).toEqual(
      [DEFAULT_PROJECT_NAME, 'banner2', 'Banner'].sort(),
    );
    expect(bus.events).toHaveLength(before + 1);
  });

  it('refuses a taken slug with CONFLICT and a bad root with INVALID_INPUT', async () => {
    const { add, projects } = setup();
    await add({ slug: 'fern', outputRoot: 'E:\\a' });

    await expect(add({ slug: 'fern', outputRoot: 'E:\\b' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const bad = add({ slug: 'rel', outputRoot: 'relative\\path' });
    await expect(bad).rejects.toBeInstanceOf(AppError);
    await expect(bad).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(projects.rows).toHaveLength(1);
  });

  it('refuses a given root that is, or holds, another project’s root, a deleted one’s too', async () => {
    const { add, projects } = setup();
    await add({ slug: 'first', outputRoot: 'E:\\work\\first' });
    const second = await add({ slug: 'second', outputRoot: 'E:\\work\\second' });
    projects.bury(second.id, '2026-10-16T12:00:00.000Z');

    for (const outputRoot of ['e:/WORK/first', 'E:\\work', 'E:\\work\\second']) {
      await expect(add({ slug: 'third', outputRoot })).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'root-taken' },
      });
    }
    expect(projects.rows).toHaveLength(2);
    await expect(add({ slug: 'third', outputRoot: 'E:\\work\\third' })).resolves.toMatchObject({
      slug: 'third',
    });
  });

  it.each([
    ['inside a model folder', 'F:\\Shared\\models\\loras', 'a model folder'],
    ['in the model folder itself, any case', 'f:/shared/MODELS/', 'a model folder'],
    ['inside the engine', 'E:\\MyStudio\\engines\\comfy\\out', "the engine's folder"],
    ['inside a service folder of data', 'E:\\MyStudio\\data\\logs\\x', 'a studio service folder'],
    ['on C:', 'C:\\Users\\me\\out', 'drive C:'],
  ])('refuses an output root %s', async (_case, outputRoot, what) => {
    const { add, projects } = setup();

    const refused = add({ slug: 'bad', outputRoot });

    await expect(refused).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(refused).rejects.toThrow(what);
    expect(projects.rows).toEqual([]);
  });

  it.each([
    'E:\\MyStudio\\data\\projects\\sandbox',
    'E:\\MyStudio\\engines-notes',
    'F:\\Shared\\models2',
    'E:\\fern new art\\out',
  ])('accepts %s', async (outputRoot) => {
    const { add } = setup();

    await expect(add({ slug: 'ok', outputRoot })).resolves.toMatchObject({ slug: 'ok' });
  });

  it('creates the sandbox only in a studio with no project, so a deleted one stays deleted', async () => {
    const { sandbox, add, projects } = setup();

    const first = await sandbox();
    // named «Колекція» as a workspace's own first one is; its slug and folder stay `sandbox`
    expect(first).toMatchObject({
      slug: 'sandbox',
      name: DEFAULT_PROJECT_NAME,
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: {
        win: 'E:\\MyStudio\\data\\projects\\sandbox',
        wsl: '/mnt/e/MyStudio/data/projects/sandbox',
      },
    });
    expect(await sandbox()).toBeUndefined();
    await expect(add({ slug: 'sandbox', outputRoot: 'E:\\x' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(projects.rows).toHaveLength(1);

    // the user's own project is there and the sandbox is gone: a restart adds nothing
    await add({ slug: 'fern', outputRoot: 'E:\\a' });
    projects.remove(first?.id ?? 'prj_zzzzzzzzzz');
    expect(await sandbox()).toBeUndefined();
    expect(projects.rows.map((row) => row.slug)).toEqual(['fern']);
  });
});

describe('listProjects order and activity', () => {
  const build = async () => {
    const projects = makeMemoryProjects();
    const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
    const bus = makeMemoryEventBus(clock);
    const add = makeAddProject({
      projects,
      workspaces: makeMemoryWorkspaces(),
      ids: makeSequentialIds(),
      clock,
      bus,
      outputRootPolicy: makeOutputRootPolicy({ drives: ['C:'], folders: [] }),
      ...MEMORY_PLACE,
    });
    const a = await add({ slug: 'a', outputRoot: 'E:\\a' });
    const b = await add({ slug: 'b', outputRoot: 'E:\\b' });
    return { projects, a, b };
  };

  it('shows the newest turn as activity, never below createdAt, and counts frames (0 when none)', async () => {
    const { projects, a, b } = await build();
    const activity = makeMemoryActivity(
      new Map([
        [a.id, { activeAt: '2026-10-20T00:00:00.000Z', frames: 3 }],
        [b.id, { activeAt: '2026-10-01T00:00:00.000Z', frames: 0 }],
      ]),
    );

    const out = await makeListProjects({
      projects,
      activity,
      workspaces: makeMemoryWorkspaces(),
    })();

    // activity is shown, it no longer ranks: the project added last stands first
    expect(out.map((e) => [e.slug, e.activeAt, e.frames])).toEqual([
      ['b', b.createdAt, 0],
      ['a', '2026-10-20T00:00:00.000Z', 3],
    ]);
  });

  it('puts a pinned project first and leaves closed ones out', async () => {
    const { projects, a, b } = await build();
    projects.pin(a.id, '2026-10-17T00:00:00.000Z');
    const list = makeListProjects({
      projects,
      activity: makeMemoryActivity(),
      workspaces: makeMemoryWorkspaces(),
    });
    expect((await list()).map((e) => e.slug)).toEqual(['a', 'b']);
    projects.close(a.id);
    expect((await list()).map((e) => e.slug)).toEqual(['b']);
    expect(b.slug).toBe('b');
  });
});
