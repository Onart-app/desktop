import { describe, expect, it } from 'vitest';

import { fakeProject } from '../../testing/fake-studio.ts';
import { newProjectInput } from './project-input.ts';

describe('the input of a new project', () => {
  it('names a free slug and no folder: the studio makes it in the workspace place', () => {
    const projects = [fakeProject('poster'), fakeProject('sandbox')];

    // a name in Cyrillic reads as a Latin slug: the input is data, held outside the assertion
    const cyrillic = 'Банер';
    expect(newProjectInput(cyrillic, projects)).toEqual({ slug: 'baner', name: cyrillic });
    expect(newProjectInput('Sandbox', projects).slug).toBe('sandbox-2');
    expect(newProjectInput('One', [])).toEqual({ slug: 'one', name: 'One' });
  });

  it('adds the project to the workspace on screen', () => {
    expect(newProjectInput('One', [], 'wsp_0000000001')).toEqual({
      slug: 'one',
      name: 'One',
      workspaceId: 'wsp_0000000001',
    });
  });
});
