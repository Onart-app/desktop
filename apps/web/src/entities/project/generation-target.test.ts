import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { computed, nextTick, ref } from 'vue';

import { fakeProject, makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useGenerationTarget } from './generation-target.ts';

import type { Project, ThreadId } from '@onart/contracts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { ProjectScope } from './scope.ts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
});

/** A scope the page above would provide, with `shown` as the project on screen (null: «Обране»). */
function build(shown: Project | null = null, anonymous = false) {
  const studio = makeFakeStudio();
  const [first, second] = [fakeProject('city', 'Town'), fakeProject('sea', 'Море')];
  studio.projects = [first, second];
  const on = ref<Project | null>(shown);
  const scope: ProjectScope = {
    project: on,
    projectId: computed(() => on.value?.id ?? null),
    threadId: computed<ThreadId | null>(() =>
      on.value === null ? null : `thr_${on.value.id.slice(-10)}`,
    ),
    favorites: computed(() => on.value === null),
    workspaceId: ref(MAIN_WORKSPACE_ID),
    anonymous: ref(anonymous),
  };
  const mounted = mountHooks(studio.client, () => useGenerationTarget(scope));
  opened.push(mounted);
  return { studio, first, second, on, target: mounted.api };
}

describe('useGenerationTarget', () => {
  it('is the project on screen with its thread', () => {
    const { first, target } = build(null);
    expect(target.value).toBeNull();
    const { target: shown } = build(first);
    expect(shown.value).toMatchObject({ projectId: first.id, name: 'Town' });
  });

  it('is the last project that was on screen in a view with none, once its thread is known', async () => {
    const { first, on, target } = build(null);
    expect(target.value).toBeNull();
    on.value = first;
    await nextTick();
    on.value = null;
    await until(() => {
      expect(target.value).toMatchObject({ projectId: first.id, name: 'Town' });
    });
  });

  it('is none in a view with none when no project was on screen yet', async () => {
    const { target } = build(null);
    await nextTick();
    expect(target.value).toBeNull();
  });

  it('never borrows a project for the anonymous session', async () => {
    const { first, on, target } = build(null, true);
    on.value = first;
    await nextTick();
    on.value = null;
    await nextTick();
    expect(target.value).toBeNull();
  });
});
