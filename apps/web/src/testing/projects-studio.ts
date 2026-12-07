import { fakeFrame, makeFakeGallery } from './fake-gallery.ts';
import { refusal } from './fake-refusal.ts';
import { fakeProject } from './fake-studio.ts';

import type { Refusal } from './fake-refusal.ts';

/**
 * A fake studio for the tests of the projects' rename and delete: «Sandbox», «Banner» (two frames and one
 * in the trash) and «Poster» (one frame), in this order. A deleted project takes its frames out of the gallery too.
 * `relocations` logs every `projects.relocate`; it answers every frame found, unless `relocateRefusal` is set (once).
 */
export function fakeProjectsStudio() {
  const gallery = makeFakeGallery();
  const studio = gallery.studio;
  const sandbox = studio.projects[0] ?? fakeProject('sandbox');
  const banner = fakeProject('banner', 'Banner');
  const poster = fakeProject('poster', 'Poster');
  studio.projects.push(banner, poster);
  gallery.frames = [
    fakeFrame({ projectId: banner.id }),
    fakeFrame({ projectId: banner.id }),
    fakeFrame({ projectId: banner.id, status: 'trashed' }),
    fakeFrame({ projectId: poster.id }),
  ];
  studio.onDelete = (id) => {
    gallery.frames = gallery.frames.filter((frame) => frame.projectId !== id);
  };
  const relocations: { id: string; outputRoot: string; undo?: boolean }[] = [];
  const refuse: { relocate?: Refusal | undefined } = {};
  const projects = studio.client.projects as unknown as Record<string, unknown>;
  projects.relocate = (input: { id: string; outputRoot: string; undo?: boolean }) => {
    relocations.push(input);
    const refused = refuse.relocate;
    refuse.relocate = undefined;
    if (refused !== undefined) {
      return Promise.reject(refusal(refused));
    }
    const project = studio.projects.find((one) => one.id === input.id);
    const frames = gallery.frames.filter((frame) => frame.projectId === input.id).length;
    return Promise.resolve({
      // the project as the studio answers it: at the folder the call named
      project:
        project === undefined
          ? undefined
          : { ...project, outputRoot: { ...project.outputRoot, win: input.outputRoot } },
      frames,
      found: frames,
      sidecars: frames,
      failedSidecars: [],
    });
  };
  return { gallery, studio, sandbox, banner, poster, relocations, refuse };
}
