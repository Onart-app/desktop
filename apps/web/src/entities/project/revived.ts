import { w } from '../../shared/i18n/index.ts';
import { projectName } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { Project } from '@onart/contracts';

/**
 * Says what a project came back from the trash as when its name was taken since (`projects.undelete` never refuses a name: it
 * answers the first free `name 2`, `name 3` …). A project that kept its name says nothing; the act's own toast already did.
 * `was` is the stored name: the two stored names are compared, and only the toast says them as the window does.
 */
export function noteRevivedName(was: string, back: Pick<Project, 'name'>): void {
  if (back.name !== was) {
    showToast({
      text: w().web.entities.project.acts.revived(projectName(back), projectName({ name: was })),
    });
  }
}
