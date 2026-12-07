import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';

import { PROJECT_SCOPE } from '../../entities/project/index.ts';
import { createStudioQueries } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { framesWord } from '../../shared/lib/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { fakeId } from '../../testing/fake-ids.ts';
import { fakeProject } from '../../testing/fake-studio.ts';
import { fakeWorkspace } from '../../testing/fake-workspaces.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { RESTORE_NEW, RESTORE_NO_CHOICE, RESTORE_ORIGIN, RESTORE_REVIVE } from './place-request.ts';
import { usePlaceDialog } from './use-place-dialog.ts';

import type { FrameId, ProjectId, WorkspaceId } from '@onart/contracts';
import type { MountedHooks } from '../../testing/hook-app.ts';

const words = (): ReturnType<typeof w>['web']['features']['frameActions'] =>
  w().web.features.frameActions;

const fid = (n: number): FrameId => fakeId('frm', 9000 + n) as FrameId;

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

const labels = (entries: readonly unknown[]): string[] =>
  entries.map((entry) =>
    typeof entry === 'object' && entry !== null && 'label' in entry ? String(entry.label) : '—',
  );

/**
 * The dialog over a fake studio of two workspaces: «Основний» (on screen) holds «Sandbox» and «Banner», «Second» holds «Moon» and
 * «Star». `homes` says which project each frame is in. `second: false` leaves one workspace.
 */
async function build(options: { second?: boolean; empty?: boolean; session?: boolean } = {}) {
  const { second = true, empty = false, session = false } = options;
  const gallery = makeFakeGallery();
  const studio = gallery.studio;
  const sandbox = studio.projects[0] ?? fakeProject('sandbox', 'Sandbox');
  const banner = fakeProject('banner', 'Banner');
  const other = fakeWorkspace('Second', 1);
  const moon = fakeProject('moon', 'Moon', other.id);
  const star = fakeProject('star', 'Star', other.id);
  studio.projects.splice(0, studio.projects.length, ...(empty ? [] : [sandbox, banner]));
  if (second) {
    studio.workspaces.push(other);
    studio.projects.push(moon, star);
  }
  gallery.frames = [1, 2, 3].map((n) => fakeFrame({ id: fid(n), projectId: banner.id }));
  const homes = new Map<FrameId, ProjectId>([
    [fid(1), banner.id],
    [fid(2), banner.id],
    [fid(3), sandbox.id],
  ]);
  const restore = vi.fn<(ids: readonly FrameId[], projectId?: ProjectId) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const moved = vi.fn<() => void>();
  const onScreen = ref<WorkspaceId | null>(MAIN_WORKSPACE_ID);
  const scope = {
    project: ref(null),
    projectId: ref(null),
    threadId: ref(null),
    favorites: ref(false),
    workspaceId: onScreen,
    anonymous: ref(session),
  };
  const mounted = mountHooks(
    studio.client,
    () => usePlaceDialog({ restore, projectOf: (id) => homes.get(id), moved }),
    (app) => {
      app.provide(PROJECT_SCOPE, scope);
    },
  );
  opened.push(mounted);
  // the lists the dialog reads are in the cache before it asks
  const queries = createStudioQueries(studio.client);
  await mounted.queryClient.query(queries.projects.list.queryOptions());
  await mounted.queryClient.query(queries.workspaces.list.queryOptions());
  return { gallery, studio, sandbox, banner, other, moon, star, restore, moved, ...mounted.api };
}

describe('the dialog where frames go: «Відновити»', () => {
  it('starts as it always did on the workspace on screen: the frames’ own project, and no workspace remembered', async () => {
    const world = await build();
    world.askRestore([{ id: fid(1), projectId: world.banner.id }]);

    expect(world.title.value).toBe(words().placeQuestion(w().common.restore, 1));
    expect(world.confirmLabel.value).toBe(w().common.restore);
    expect(world.place.value).toMatchObject({
      label: words().workspaceLabel,
      value: MAIN_WORKSPACE_ID,
    });
    expect(world.target.value).toBe(world.banner.id);
    expect(labels(world.entries.value)).toEqual(['Sandbox', 'Banner', '—', words().newCollection]);

    await world.confirm();
    expect(world.restore).toHaveBeenCalledWith([fid(1)]);
  });

  it('in another workspace the list is that workspace’s without «На свої місця», and the start returns on the way back', async () => {
    const world = await build();
    world.askRestore([
      { id: fid(1), projectId: world.banner.id },
      { id: fid(3), projectId: world.sandbox.id },
    ]);
    expect(world.target.value).toBe(RESTORE_ORIGIN);

    world.choosePlace(world.other.id);
    expect(labels(world.entries.value)).toEqual(['Moon', 'Star', '—', words().newCollection]);
    expect(world.target.value).toBe(world.moon.id);

    world.choosePlace(MAIN_WORKSPACE_ID);
    expect(labels(world.entries.value)[0]).toBe(words().backHome);
    expect(world.target.value).toBe(RESTORE_ORIGIN);

    world.choosePlace(world.other.id);
    world.choose(world.star.id);
    await world.confirm();
    expect(world.restore).toHaveBeenCalledWith([fid(1), fid(3)], world.star.id);
  });

  it('a gone source leaves no choice on the workspace on screen, and another workspace’s first project there', async () => {
    const world = await build();
    world.askRestore([{ id: fid(1), projectId: world.banner.id, deleted: true }]);
    expect(world.target.value).toBe(RESTORE_NO_CHOICE);
    await world.confirm();
    expect(world.restore).not.toHaveBeenCalled();

    world.choosePlace(world.other.id);
    expect(world.target.value).toBe(world.moon.id);

    world.choosePlace(MAIN_WORKSPACE_ID);
    expect(world.target.value).toBe(RESTORE_NO_CHOICE);
  });

  it('frames from one project in the trash start on «Відновити колекцію «X»»: the project comes back, then the frames go home', async () => {
    const world = await build();
    world.studio.projects = world.studio.projects.filter((one) => one.id !== world.banner.id);
    world.studio.trashedProjects.push(world.banner);
    world.askRestore([
      { id: fid(1), projectId: world.banner.id, deleted: true, revivable: 'Banner' },
      { id: fid(2), projectId: world.banner.id, deleted: true, revivable: 'Banner' },
    ]);

    expect(world.target.value).toBe(RESTORE_REVIVE);
    expect(labels(world.entries.value)[0]).toBe(words().restoreCollection('Banner'));
    // another workspace's list has no such row
    world.choosePlace(world.other.id);
    expect(labels(world.entries.value)).toEqual(['Moon', 'Star', '—', words().newCollection]);
    world.choosePlace(MAIN_WORKSPACE_ID);
    expect(world.target.value).toBe(RESTORE_REVIVE);

    await world.confirm();

    expect(world.studio.undeleted).toEqual([{ id: world.banner.id }]);
    expect(world.restore).toHaveBeenCalledWith([fid(1), fid(2)]);
  });

  it('a buried project offers no revival and no way home', async () => {
    const world = await build();
    world.askRestore([{ id: fid(1), projectId: world.banner.id, deleted: true }]);
    expect(labels(world.entries.value)).not.toContain(words().restoreCollection('Banner'));

    world.askRestore([
      { id: fid(1), projectId: world.banner.id, deleted: true },
      { id: fid(3), projectId: world.sandbox.id },
    ]);
    expect(world.target.value).toBe(RESTORE_NO_CHOICE);
    expect(labels(world.entries.value)).not.toContain(words().backHome);
  });

  it('frames from a project in the trash and a living one start on «На свої місця»: the project comes back, each frame goes home', async () => {
    const world = await build();
    world.studio.projects = world.studio.projects.filter((one) => one.id !== world.banner.id);
    world.studio.trashedProjects.push(world.banner);
    world.askRestore([
      { id: fid(1), projectId: world.banner.id, deleted: true, revivable: 'Banner' },
      { id: fid(3), projectId: world.sandbox.id },
    ]);

    expect(world.target.value).toBe(RESTORE_ORIGIN);
    expect(labels(world.entries.value)[0]).toBe(words().backHome);

    await world.confirm();

    expect(world.studio.undeleted).toEqual([{ id: world.banner.id }]);
    expect(world.restore).toHaveBeenCalledWith([fid(1), fid(3)]);
  });

  it('a project that cannot come back leaves the frames in the trash and says so', async () => {
    const world = await build();
    world.askRestore([
      { id: fid(1), projectId: world.banner.id, deleted: true, revivable: 'Banner' },
    ]);

    await world.confirm();

    expect(toasts.map((toast) => toast.text)).toEqual([words().notRevived('«Banner»')]);
    expect(world.restore).not.toHaveBeenCalled();
  });

  it('«На свої місця» goes on when one project cannot come back: the others’ frames are restored, the toast names that one', async () => {
    const world = await build();
    world.studio.projects = world.studio.projects.filter((one) => one.id !== world.banner.id);
    world.studio.trashedProjects.push(world.banner);
    world.askRestore([
      { id: fid(1), projectId: world.banner.id, deleted: true, revivable: 'Banner' },
      { id: fid(2), projectId: 'gone' as ProjectId, deleted: true, revivable: 'Star' },
      { id: fid(3), projectId: world.sandbox.id },
    ]);
    expect(world.target.value).toBe(RESTORE_ORIGIN);

    await world.confirm();

    expect(world.studio.undeleted).toEqual([{ id: world.banner.id }, { id: 'gone' }]);
    expect(world.restore).toHaveBeenCalledWith([fid(1), fid(3)]);
    expect(toasts.map((toast) => toast.text)).toEqual([words().notRevived('«Star»')]);
  });

  it('a project the studio refuses to make leaves the frames where they are, and a second press does nothing', async () => {
    const world = await build();
    world.studio.client.projects.add = () => Promise.reject(new Error('refused'));
    world.askRestore([{ id: fid(1), projectId: world.banner.id }]);
    world.choose(RESTORE_NEW);

    await world.confirm();
    await world.confirm();

    expect(toasts.map((toast) => toast.text)).toEqual([words().notCreated]);
    expect(world.restore).not.toHaveBeenCalled();
  });

  it('«Нова колекція» in another workspace is made there', async () => {
    const world = await build();
    world.askRestore([{ id: fid(1), projectId: world.banner.id }]);
    world.choosePlace(world.other.id);
    world.choose(RESTORE_NEW);

    await world.confirm();

    expect(world.studio.added.at(-1)).toMatchObject({ workspaceId: world.other.id });
    expect(world.restore).toHaveBeenCalledTimes(1);
    expect(world.restore.mock.calls[0]?.[1]).toBeDefined();
  });

  it('draws no workspace cell with one workspace, and asks nothing about nothing', async () => {
    const world = await build({ second: false });
    world.askRestore([]);
    expect(world.open.value).toBe(false);

    world.askRestore([{ id: fid(1), projectId: world.banner.id }]);
    expect(world.open.value).toBe(true);
    expect(world.place.value).toBeUndefined();
    expect(world.label.value).toBe(words().whereLabel);
  });

  it('with no project at all offers «Нова колекція»', async () => {
    const world = await build({ empty: true });
    world.askRestore([{ id: fid(1), projectId: undefined }]);
    expect(world.target.value).toBe(RESTORE_NEW);
    expect(labels(world.entries.value)).toEqual([words().newCollection]);
  });
});

describe('the dialog where frames go: «Перемістити»', () => {
  it('starts on the workspace on screen with the first project that is not the frames’ own, and does not offer that one', async () => {
    const world = await build();
    world.askMove([fid(1), fid(2)]);

    expect(world.title.value).toBe(words().placeQuestion(words().verbMove, 2));
    expect(world.confirmLabel.value).toBe(words().verbMove);
    expect(labels(world.entries.value)).toEqual(['Sandbox', '—', words().newCollection]);
    expect(world.target.value).toBe(world.sandbox.id);
  });

  it('frames from several projects offer every project of the workspace, the first chosen', async () => {
    const world = await build();
    world.askMove([fid(1), fid(3)]);

    expect(labels(world.entries.value)).toEqual(['Sandbox', 'Banner', '—', words().newCollection]);
    expect(world.target.value).toBe(world.sandbox.id);
  });

  it('moves into a project of another workspace, tells where they went and drops the selection', async () => {
    const world = await build();
    world.askMove([fid(1)]);
    world.choosePlace(world.other.id);
    expect(world.target.value).toBe(world.moon.id);

    await world.confirm();

    expect(world.gallery.calls.move).toEqual([{ ids: [fid(1)], projectId: world.moon.id }]);
    expect(world.moved).toHaveBeenCalledOnce();
    expect(toasts.at(-1)?.text).toBe(words().moved(framesWord(1), '«Second» / «Moon»'));
  });

  it('a move inside the workspace on screen names the project alone', async () => {
    const world = await build();
    world.askMove([fid(1)]);
    await world.confirm();
    expect(toasts.at(-1)?.text).toBe(words().moved(framesWord(1), '«Sandbox»'));
  });

  it('with nowhere to go but a new project, makes it in the chosen workspace and moves there', async () => {
    const world = await build({ empty: true });
    world.askMove([fid(1)]);
    expect(world.target.value).toBe(RESTORE_NEW);

    await world.confirm();

    expect(world.studio.added.at(-1)).toMatchObject({ workspaceId: MAIN_WORKSPACE_ID });
    expect(world.gallery.calls.move).toHaveLength(1);
  });

  it('a choice is not remembered: the next dialog opens on the workspace on screen again', async () => {
    const world = await build();
    world.askMove([fid(1)]);
    world.choosePlace(world.other.id);
    world.setOpen(false);

    world.askMove([fid(1)]);
    expect(world.place.value?.value).toBe(MAIN_WORKSPACE_ID);
  });
});

describe('the dialog where frames go: the anonymous session’s «Зберегти»', () => {
  it('keeps instead of moving and remembers the workspace picked, which the next dialog opens on', async () => {
    const world = await build({ session: true });
    world.askMove([fid(1)]);

    expect(world.title.value).toBe(words().placeQuestion(words().verbKeep, 1));
    expect(world.confirmLabel.value).toBe(words().verbKeep);
    expect(world.place.value?.entries).toHaveLength(2);
    // nothing is the frames’ own: every project of the workspace is offered
    expect(labels(world.entries.value)).toEqual(['Sandbox', 'Banner', '—', words().newCollection]);

    world.choosePlace(world.other.id);
    world.setOpen(false);
    world.askMove([fid(1)]);
    expect(world.place.value?.value).toBe(world.other.id);

    await world.confirm();
    expect(toasts.at(-1)?.text).toBe(words().savedIn('Moon'));
  });
});
