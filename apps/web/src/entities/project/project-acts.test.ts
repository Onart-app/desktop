import { afterEach, describe, expect, it } from 'vitest';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { recordAct, useActStore } from '../../shared/lib/index.ts';
import { clearToasts } from '../../shared/ui/index.ts';
import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { projectAddFlips } from './add-act.ts';
import { newProjectInput } from './project-input.ts';
import { usePinProject } from './pin.ts';
import { useRenameProject } from './rename.ts';

import type { MountedHooks } from '../../testing/hook-app.ts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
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
  const mounted = mountHooks(studio.client, () => ({
    rename: useRenameProject(),
    pin: usePinProject(),
  }));
  opened.push(mounted);
  const project = studio.projects[0];
  if (project === undefined) {
    throw new Error('the fake studio has no project');
  }
  return { studio, project, hooks: mounted.api, mounted };
}

describe('the acts on projects enter the history with their inverse', () => {
  it('a rename swaps the name that stands now for the old one, and its redo writes it back', async () => {
    const { studio, project, hooks } = build();
    expect(await hooks.rename(project, 'Renamed')).toBe(true);
    expect(useActStore().rows.at(-1)?.label).toBe(w().web.entities.project.acts.renamed('Renamed'));
    expect((await flip('undo')).kind).toBe('done');
    expect(studio.projects[0]?.name).toBe(project.name);
    expect((await flip('redo')).kind).toBe('done');
    expect(studio.projects[0]?.name).toBe('Renamed');
  });

  it('a pin is undone by the other state and a refused one leaves no row', async () => {
    const { studio, project, hooks } = build();
    expect(await hooks.pin(project, true)).toBe(true);
    await flip('undo');
    expect(studio.pinned.map((call) => call.pinned)).toEqual([true, false]);
    await flip('redo');
    expect(studio.pinned.at(-1)).toEqual({ id: project.id, pinned: true });
    const rows = useActStore().rows.length;
    studio.refuseNext.pin = { code: 'NOT_FOUND' };
    expect(await hooks.pin(project, false)).toBe(false);
    expect(useActStore().rows).toHaveLength(rows);
  });

  it('an add is undone while the project is empty, comes back by the same input, and ends once a frame is in it', async () => {
    const studio = makeFakeStudio();
    const mounted = mountHooks(studio.client, () => useStudioApi());
    opened.push(mounted);
    const { client, orpc } = mounted.api;
    const input = newProjectInput('Fresh', studio.projects);
    const made = await client.projects.add(input);
    recordAct({
      mark: 'setting',
      label: 'Колекцію додано',
      ...projectAddFlips({ client, orpc, queryClient: mounted.queryClient }, made, input),
    });
    expect((await flip('undo')).kind).toBe('done');
    expect(studio.deleted).toEqual([{ id: made.id, ifEmpty: true }]);
    expect((await flip('redo')).kind).toBe('done');
    const again = studio.projects.find((one) => one.name === 'Fresh');
    expect(again?.id).not.toBe(made.id);
    studio.frames.push({ projectId: again?.id ?? '' });
    const outcome = await flip('undo');
    expect(outcome.kind).toBe('dead');
    expect(studio.projects.find((one) => one.id === again?.id)).toBeDefined();
  });
});
