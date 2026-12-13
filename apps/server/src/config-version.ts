/**
 * The version of `config.json`. A file carries `version`, the shape of its keys: the one write path (`writeConfigFile`) stamps it, and
 * the read (`readConfigFile`) brings a file of an older version up to the current one through the reader of each version in turn, so
 * every value a person set keeps its meaning. A file without the key is version 0, the shape before the key. A file of a newer version
 * is not touched here: the schema reads it past the keys it does not know (`parseStored`) and the write keeps its version.
 */
import { isRecord } from '@onart/contracts';

/** The version this build writes. A change of the file's shape adds a reader below and raises this by one. */
export const CONFIG_VERSION = 1;

/** One older version's reader: the file as that version wrote it, in the next version's shape (its `version` is set by the caller). */
type Reader = (file: Readonly<Record<string, unknown>>) => Record<string, unknown>;

/**
 * The reader of each older version, by the version it reads.
 * - 0: a file from before the key. Its keys are the ones the schema still names, so every one keeps its meaning as it stands: the
 *   one server of the assistant held as `baseUrl`, `apiKey`, `model` and `sampling` is read as the first of `llm.servers`, in use
 *   (`settings-llm-servers.ts`), and the first change of that section writes it so; the retired `modelDirs` and the older memory
 *   overrides are read by the schema. The reader keeps the keys where they are, so a bad old value is refused under the key he typed.
 */
const READERS: ReadonlyMap<number, Reader> = new Map<number, Reader>([
  [0, (file) => ({ ...file })],
]);

/** The version a file holds: 0 when it holds none, `undefined` when the key is not a whole number (the schema refuses it). */
const versionOf = (file: Readonly<Record<string, unknown>>): number | undefined =>
  file.version === undefined
    ? 0
    : typeof file.version === 'number' && Number.isInteger(file.version)
      ? file.version
      : undefined;

/** `file` read at the current version: each older version's reader applied in turn; a file of the current or a newer version, or not a record, as it is. */
export const readAtCurrentVersion = (file: unknown): unknown => {
  if (!isRecord(file)) {
    return file;
  }
  let version = versionOf(file);
  if (version === undefined || version >= CONFIG_VERSION) {
    return file;
  }
  let current: Record<string, unknown> = { ...file };
  while (version < CONFIG_VERSION) {
    const reader = READERS.get(version);
    if (reader === undefined) {
      throw new Error(`config.json has no reader for version ${String(version)}`);
    }
    current = reader(current);
    version += 1;
  }
  return { ...current, version };
};

/** `content` as the one write path writes it: at the current version (an older shape read first), `version` first; a newer file keeps its version. */
export const stampedWithVersion = (content: unknown): unknown => {
  const file = readAtCurrentVersion(content);
  if (!isRecord(file)) {
    return file;
  }
  const held = versionOf(file);
  return {
    version: held === undefined ? CONFIG_VERSION : Math.max(held, CONFIG_VERSION),
    ...Object.fromEntries(Object.entries(file).filter(([key]) => key !== 'version')),
  };
};
