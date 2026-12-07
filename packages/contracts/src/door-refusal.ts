/**
 * Why a generating door refused at once: the typed `details.reason` of the refusal `generate.submit`, `postprocess.run` and
 * `memory.load` answer when what the work stands on is missing. The words a person reads come from the reason, never from the
 * message; `onart` and MCP carry the same `details`, so an agent reads the same reason and its `hint`.

 * - `engine-missing`: `ENGINE_UNAVAILABLE`, the local engine is not installed; the way out is the first run's engine step.
 * - `engine-installing`: `ENGINE_UNAVAILABLE`, an install or sync has the engine out of use; the way out is to wait.
 * - `model-files`: `CONFLICT` with `details { model, files: [{ role, variant?, name }] }`, a model file or a procedure's
 *   file (`model` is then the procedure's kind, `variant` absent) is not on disk; the way out is its download.
 * - `no-helper`: `CONFLICT` with `details { kind }`, no model of the helper kind (`upscaler`, `cutout`) a procedure runs on is
 *   installed; the way out is the helper catalog.
 * - `nothing-to-whiten`: `CONFLICT` with `details { ground: 'white-already' | 'not-white' }`, a whiten that would change nothing:
 *   the frame was made by whitening, or its ground is not near white.
 * - `provider-key-missing`: `ENGINE_UNAVAILABLE`, `details { provider }`, a remote model whose provider has no key stored; the way
 *   out is the key in the settings.
 * - `cloud-not-for-session`: `CONFLICT`, a remote model asked in the anonymous session: its prompt and pictures would leave this PC
 *   and the session leaves no trace; the way out is a project of the user's.
 * - `agent-cannot-spend`: `FORBIDDEN`, an agent asked a remote model while the user's switch for agents is off; tell the user.
 * - `spend-limit`: `CONFLICT` with `details { model, provider, price, left, currency }`, a remote model's request (or, once it runs, its
 *   frame) that would pass the user's monthly limit; `price` is the request's estimate, `left` what remains this month.
 * - `price-unknown`: `CONFLICT` with `details { model, provider }`, a remote model asked while a monthly limit is set and the
 *   provider's price for it is not known (it could not be read); the limit cannot be judged, so nothing is sent.
 * - `remote-model`: `CONFLICT`, a load or a procedure asked of a remote model: it has nothing to load here and runs no procedure.
 * - `turn-ended`: `CONFLICT`, `generate.more` by `count` of a request with no frame queued, waiting or running; more variants of a
 *   finished request are a new request.
 * - `seed-taken`: `CONFLICT` with `details { seeds }`, `generate.more` by `seeds` where a job of the request already holds one live,
 *   done or cached.
 * - `not-generate`: `CONFLICT`, `generate.more` of a turn that is not a generation (a procedure's, a note, an import).
 * - `dev-only`: `CONFLICT`, `frames.areas` in an installed studio: only a development build keeps the pictures of the area passes.
 * - `updating`: `CONFLICT`, a new frame, a post-process, a helper call or a frame of the anonymous session asked while an update
 *   copies the studio's data and stops it for the installer; the way out is to wait for the new version to start.
 */
export const DOOR_REFUSAL = {
  engineMissing: 'engine-missing',
  engineInstalling: 'engine-installing',
  modelFiles: 'model-files',
  noHelper: 'no-helper',
  nothingToWhiten: 'nothing-to-whiten',
  providerKeyMissing: 'provider-key-missing',
  cloudNotForSession: 'cloud-not-for-session',
  agentCannotSpend: 'agent-cannot-spend',
  spendLimit: 'spend-limit',
  priceUnknown: 'price-unknown',
  remoteModel: 'remote-model',
  turnEnded: 'turn-ended',
  seedTaken: 'seed-taken',
  notGenerate: 'not-generate',
  devOnly: 'dev-only',
  updating: 'updating',
} as const;

/** One `details.reason` of a refusal at a generating door. */
export type DoorRefusalReason = (typeof DOOR_REFUSAL)[keyof typeof DOOR_REFUSAL];
