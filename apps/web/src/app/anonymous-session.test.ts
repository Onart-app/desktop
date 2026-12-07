import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click, need } from './gallery-harness.ts';
import { menuRows, openProjects, useProjectsHarness } from './projects-harness.ts';

useProjectsHarness();

// The anonymous session: no pill in the top bar, in or outside the session. Outside it the workspace menu's last row
// enters the live session and ends with a red end button; inside it line 2 starts with the session's head — its menu and its end button.
// Both ends ask the one question and end the session only after [Завершити].

const AT = '2026-10-29T10:00:00.000Z';

/** Answers the question that ends the session: yes. */
async function confirmEnd(): Promise<void> {
  const question = await until(() => need(document.body, '[role="alertdialog"]'));
  expect(question.textContent).toContain(
    w().web.entities.workspace.anonymous.endQuestion(2, w().web.shared.lib.plural.image(2)),
  );
  const confirm = [...question.querySelectorAll('button')].find(
    (button) => button.textContent.trim() === w().web.entities.workspace.anonymous.endConfirm,
  );
  click(confirm ?? question);
}

describe('the anonymous session', () => {
  it('has no pill in the top bar, and its menu row ends it with its own button after the one question', async () => {
    const world = fakeProjectsStudio();
    const { root, studio } = await openProjects(world);

    // another window started the session: this one hears the event, and still draws no pill
    const session = await studio.client.anonymous.start();
    studio.anonymous.unsaved = 2;
    studio.emit({ id: 9000, type: 'workspace.changed', at: AT, data: { id: session.workspaceId } });
    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows()).toEqual([
        w().web.entities.workspace.menu.newWorkspace,
        w().web.shared.lib.seedNames.mainWorkspace,
        w().web.shared.lib.seedNames.anonymousWorkspace,
      ]);
    });
    expect(root.querySelector('[data-testid="anonymous"]')).toBeNull();
    expect(root.querySelector('.c-top-bar [data-testid="anonymous-trigger"]')).toBeNull();

    // the row's end button asks first; the session ends only after [Завершити]
    click(need(document.body, '[data-menu-trail="end-session"]'));
    await confirmEnd();
    await until(() => {
      expect(studio.anonymous.ends).toEqual([true]);
    });
  });
});
