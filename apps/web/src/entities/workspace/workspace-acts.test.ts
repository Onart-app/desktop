import { afterEach, describe, expect, it } from 'vitest';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  recordAct,
  showSide,
  useActStore,
  useFinishedStore,
  useNotificationStore,
} from '../../shared/lib/index.ts';
import { clearToasts } from '../../shared/ui/index.ts';
import { fakeJob } from '../../testing/fake-gallery.ts';
import { fakeProject, makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useWorkspaceActions } from './actions.ts';
import { useSessionEnd } from './use-anonymous.ts';

import type { MountedHooks } from '../../testing/hook-app.ts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  showSide('normal');
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** One step of the journal's boundary, as Ctrl+Z and Ctrl+Shift+Z take it. */
async function flip(direction: 'undo' | 'redo') {
  return useActStore().flipLatest(direction);
}

function build() {
  const studio = makeFakeStudio();
  const mounted = mountHooks(studio.client, () => useWorkspaceActions());
  opened.push(mounted);
  return { studio, acts: mounted.api, mounted };
}

/** A value a step of the test made, or a failure that names it. */
function need<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new Error(`the test needs ${what}`);
  }
  return value;
}

describe('the lists of the anonymous session', () => {
  it("go when the session ends, by this window's hand or another's; a row of the normal side stays", async () => {
    const studio = makeFakeStudio();
    await studio.client.anonymous.start();
    const mounted = mountHooks(studio.client, () => {
      useSessionEnd();
      return useStudioApi();
    });
    opened.push(mounted);
    const statusKey = mounted.api.orpc.anonymous.status.key({ type: 'query' });
    await until(() => {
      expect(mounted.queryClient.getQueryData(statusKey)).toMatchObject({ active: true });
    });
    const sides = { undo: () => undefined, redo: () => undefined };
    const finished = useFinishedStore();
    const notifications = useNotificationStore();
    const sessionJob = fakeJob({ state: 'done' });
    const plainJob = fakeJob({ state: 'done' });
    showSide('session');
    recordAct({ mark: 'setting', label: 'session', ...sides });
    finished.note(sessionJob, 'session');
    notifications.notify({ text: 'session failed', tone: 'failed' });
    showSide('normal');
    recordAct({ mark: 'setting', label: 'plain', ...sides });
    finished.note(plainJob, 'normal');
    notifications.notify({ text: 'plain failed', tone: 'failed' });

    await studio.client.anonymous.end({ discard: true });
    await mounted.queryClient.invalidateQueries({ queryKey: statusKey });

    await until(() => {
      expect(useActStore().rows.map((row) => row.label)).toEqual(['plain']);
    });
    showSide('session');
    expect(useActStore().rows).toEqual([]);
    expect(finished.rows).toEqual([]);
    expect(notifications.rows).toEqual([]);
    showSide('normal');
    expect(finished.rows.map((row) => row.job.id)).toEqual([plainJob.id]);
    expect(notifications.rows.map((row) => row.text)).toEqual(['plain failed']);
  });
});

describe('the acts on workspaces enter the history with their inverse', () => {
  it('an add is undone by deleting the empty workspace and redone by adding it again', async () => {
    const { studio, acts } = build();
    const made = need(await acts.add(studio.workspaces), 'the new workspace');
    expect(useActStore().rows.at(-1)?.label).toBe(w().web.entities.workspace.acts.added(made.name));
    expect((await flip('undo')).kind).toBe('done');
    expect(studio.workspaceCalls.deleted).toEqual([{ id: made.id }]);
    expect((await flip('redo')).kind).toBe('done');
    expect(studio.workspaceCalls.added.map((call) => call.name)).toEqual([made.name, made.name]);
  });

  it('an add whose workspace holds something ends the row instead of deleting it', async () => {
    const { studio, acts } = build();
    const made = need(await acts.add(studio.workspaces), 'the new workspace');
    const inside = fakeProject('inside', 'Inside', made.id);
    studio.projects.push(inside);
    studio.frames.push({ projectId: inside.id });
    const outcome = await flip('undo');
    expect(outcome.kind).toBe('dead');
    expect(studio.workspaces.some((one) => one.id === made.id)).toBe(true);
  });

  it('an add whose undo is refused while the gallery moves keeps its row', async () => {
    const { studio, acts } = build();
    const made = need(await acts.add(studio.workspaces), 'the new workspace');
    studio.refuseNext.workspace = { code: 'CONFLICT', reason: 'moving' };
    const outcome = await flip('undo');
    expect(outcome.kind).not.toBe('dead');
    expect(useActStore().rows.some((row) => row.label.includes(made.name))).toBe(true);
    expect((await flip('undo')).kind).toBe('done');
  });

  it('a rename and a move swap the value that stands now for the old one', async () => {
    const { studio, acts } = build();
    const first = need(studio.workspaces[0], 'the first workspace');
    const other = need(await acts.add(studio.workspaces), 'the new workspace');
    expect(await acts.rename(first.id, 'Another')).toBe(true);
    await flip('undo');
    expect(studio.workspaces[0]?.name).toBe(first.name);
    await flip('redo');
    expect(studio.workspaces[0]?.name).toBe('Another');

    const project = need(studio.projects[0], 'a project');
    expect(await acts.moveProject(project, other)).toBe(true);
    await flip('undo');
    expect(studio.workspaceCalls.moved.at(-1)).toEqual({
      projectId: project.id,
      workspaceId: first.id,
    });
    await flip('redo');
    expect(studio.workspaceCalls.moved.at(-1)?.workspaceId).toBe(other.id);
  });
});
