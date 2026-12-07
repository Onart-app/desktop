import { base } from './api-base.ts';
import { UpdateStatusSchema } from './update.ts';

/**
 * The `update` group of the API (the «Оновлення» row of «Застосунок»): whether a newer release of the app stands in the release repository.
 * The studio checks by itself at start and every 24 hours; `apply` installs the newer version it found, `cancel` ends the act before
 * the studio is stopped.
 */
export const updateProcedures = {
  /**
   * The running version, the newer release when one stands (with its notes and the two files that make it installable), why the last
   * check could not tell and the time of the last good one. Answers from the last check at once; `update.status` events follow each
   * change. Changes nothing. Any host.
   */
  status: base.output(UpdateStatusSchema),
  /**
   * Checks the release repository now and answers the status after it. A repository that cannot be reached is not an error: the status
   * says why (`problem`) and keeps the last good answer. Sends only the request for the latest release (no id of this PC). Any host.
   */
  check: base.output(UpdateStatusSchema),
  /**
   * «Оновити»: installs the newer release the last check found. The act waits for the studio's work to end (it cuts none), downloads
   * the installer into the data folder's `updates` folder, checks its SHA-256 against the release's `.sha256` file, copies the
   * database and the config, then hands the studio to the app window, which stops it as a quit does, runs the installer and exits;
   * the new version starts at the installer's end. Answers at once with the status (`act` says where it stands); `update.status`
   * events follow each step. Any failure before the stop changes nothing and is the status's `act`. `NOT_FOUND` when no newer release
   * stands; `CONFLICT` (`reason: 'running'`) while an act runs. PC-only.
   */
  apply: base.output(UpdateStatusSchema),
  /**
   * Ends the act while it waits, downloads, verifies or copies; nothing changes. An act that has handed the studio over cannot be
   * ended. Answers the status. PC-only.
   */
  cancel: base.output(UpdateStatusSchema),
};
