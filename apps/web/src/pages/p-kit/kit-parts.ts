/** Why a component of `shared/ui` is not drawn in the kit on its own. */
export type KitPart =
  /** A part of another component, drawn inside it: `of` is that component's folder, which the kit draws and which imports the part. */
  | { readonly of: string }
  /** Mounted once by the app's root, so no page can hold it: the kit draws what it draws (a toast, a badge). */
  | { readonly shell: string };

/**
 * The components of `shared/ui` the kit page (`/app/#/kit`) does not draw as a tag of their own, each with the reason. The kit test fails
 * for a component that is neither drawn nor listed here, and for a row here whose component is drawn, gone or does not hold what the row
 * says: a new component is drawn in `index.vue` with its states (skill add-ui-component) or listed here as part of the one that holds it.
 */
export const KIT_PARTS: Readonly<Record<string, KitPart>> = {
  'c-book-cover': { of: 'c-book' },
  'c-doc-image': { of: 'c-doc' },
  'c-doc-line': { of: 'c-doc' },
  'c-hub-action': { of: 'c-catalog-card' },
  'c-hub-name': { of: 'c-catalog-card' },
  'c-hub-word': { of: 'c-catalog-card' },
  'c-hub-installed': { of: 'c-hub-detail' },
  'c-hub-pictures': { of: 'c-hub-detail' },
  'c-hub-readme': { of: 'c-hub-detail' },
  'c-hub-wait': { of: 'c-hub-list' },
  'c-settings-gate': { of: 'c-hub-list' },
  'c-image-checker': { of: 'c-image-stage' },
  'c-image-picture': { of: 'c-image-stage' },
  'c-source-choice': { of: 'c-catalog-head' },
  'c-agent-strip': { shell: 'app/c-app-root/index.vue' },
  'c-drag-badge-host': { shell: 'app/c-app-root/index.vue' },
  'c-toast-host': { shell: 'app/c-app-root/index.vue' },
};
