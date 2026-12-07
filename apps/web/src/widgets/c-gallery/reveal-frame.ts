import type { CardId, ProjectId } from '@onart/contracts';

/** A card whose tile the gallery is asked to bring into view in a project once that project is open (`useGalleryView().revealFrame`, «Відкрити в колекції», 3.148): a frame's card, since a version has no tile of its own. */
export interface RevealRequest {
  card: CardId;
  /** The project the frame lives in: the request waits until this one is on screen, so the view it came from (which holds the frame too) never answers it. */
  projectId: ProjectId;
}

/** What the gallery does next about a {@link RevealRequest}. */
export type RevealStep =
  /** Not yet: another project is on screen, or a page is on its way. */
  | 'wait'
  /** The frame is in the flow: select it and scroll to it. */
  | 'show'
  /** Not in the pages loaded so far and more follow: ask for the next one. */
  | 'fetch'
  /** Every page is loaded and the frame is not there while a vote or author filter narrows the list: widen it and look again. */
  | 'relax'
  /** The frame is not in this project's list at all, or the list failed to come: drop the request, nothing else changes. */
  | 'give-up';

/** What `revealStep` decides from. */
export interface RevealState {
  /** The project on screen is the request's. */
  inProject: boolean;
  /** The frame is in the flow. */
  found: boolean;
  /** A first page or a next page is on its way. */
  loading: boolean;
  /** The list failed: asking again would fail in a loop, each failure waking the next ask. */
  failed: boolean;
  /** More pages follow the loaded ones. */
  hasNext: boolean;
  /** The vote filter or the author filter hides some frames of the project. */
  narrowed: boolean;
}

/**
 * The next step of bringing a frame of a project into view: the frame may lie far down a long project, so the gallery pages on until it
 * comes; a filter the user left set (a vote, an author) may be what hides it, so it is widened once, when all the pages have come.
 */
export function revealStep({
  inProject,
  found,
  loading,
  failed,
  hasNext,
  narrowed,
}: RevealState): RevealStep {
  if (!inProject) {
    return 'wait';
  }
  if (found) {
    return 'show';
  }
  if (loading) {
    return 'wait';
  }
  if (failed) {
    return 'give-up';
  }
  if (hasNext) {
    return 'fetch';
  }
  return narrowed ? 'relax' : 'give-up';
}
