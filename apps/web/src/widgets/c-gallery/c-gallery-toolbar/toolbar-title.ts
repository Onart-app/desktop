import { w } from '../../../shared/i18n/index.ts';

/** The anonymous session's title after its head: what a project's name is on a project's line. */
export const sessionTitle = (): string => w().web.widgets.cGallery.toolbar.sessionTitle;

/** What the toolbar's title needs to be told: where the gallery stands. */
export interface ToolbarTitleInput {
  /** The anonymous session is on screen. */
  readonly anonymous: boolean;
  /** The trash view. */
  readonly trash: boolean;
  /** The workspace's favourites view. */
  readonly favorites: boolean;
  /** A collection's view is open; the title is `collectionName`. */
  readonly inCollection?: boolean;
  /** The open collection's name (`''` while the list loads). */
  readonly collectionName?: string | undefined;
  /** The project on screen, if any. */
  readonly projectName: string | undefined;
}

/** The heading of the gallery's line: «Створено» in the session, «Кошик», «Обране», the collection's name, or the project's name (`''` while it loads). */
export function toolbarTitle({
  anonymous,
  trash,
  favorites,
  inCollection = false,
  collectionName,
  projectName,
}: ToolbarTitleInput): string {
  if (anonymous) {
    return sessionTitle();
  }
  if (trash) {
    return w().web.entities.project.trash;
  }
  if (inCollection) {
    return collectionName ?? '';
  }
  return favorites ? w().web.entities.project.favorites : (projectName ?? '');
}
