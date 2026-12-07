/**
 * Whether the system drive is kept clear of everything the app writes. The repo's own studio runs on a PC with
 * spare drives and keeps every guard; an installed app goes where its person put it, so a PC with one drive works.
 * The one answer for every place that guards the drive: the folder checks, the model roots, the engine install, the
 * engine launcher and the shell's data folder.
 */
export const keepsOffSystemDrive = (build: { readonly packaged: boolean }): boolean =>
  !build.packaged;
