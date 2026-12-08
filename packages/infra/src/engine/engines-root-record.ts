import { access, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';
import { ownedFolder } from '../files/owned-folder.ts';

/** The file in an engines' root that lists the config files of the studios sharing it. */
export const ENGINES_ROOT_RECORD_FILE = '.onart-engines-root.json';

/**
 * The file in a models folder that lists the config files of the studios using it: the uninstaller reads it, so removing one copy
 * of Onart never offers the models another copy still reads.
 */
export const MODELS_ROOT_RECORD_FILE = '.onart-models-root.json';

const RecordSchema = z.object({ configs: z.array(z.string().min(1)) });

/** The key two spellings of one config file share: resolved and lower-cased (Windows paths are case-insensitive). */
const keyOf = (file: string): string => resolve(file).toLowerCase();

/** The last act on each record this process changes, as the tail the next one waits for. */
const lastAct = new Map<string, Promise<unknown>>();

/**
 * Runs `act`, a read-then-write of one record, after every earlier act on the same record has ended: a listing and an unlisting that
 * overlap would each read the old list, and the one that writes last would bring back what the other took out (a folder the studio
 * left then keeps a record that lists it, and cannot go as an empty one). Acts on other records do not wait for each other.
 */
const inTurn = async (root: string, record: string, act: () => Promise<void>): Promise<void> => {
  const key = resolve(root, record).toLowerCase();
  const turn = (lastAct.get(key) ?? Promise.resolve()).then(act, act);
  const tail = turn.catch(() => undefined); // the failure goes to the caller of `act`; the next act waits for the end, not the outcome
  lastAct.set(key, tail);
  try {
    await turn;
  } finally {
    if (lastAct.get(key) === tail) {
      lastAct.delete(key);
    }
  }
};

const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false, // a file we cannot reach is none: a copy whose config is gone shares nothing any more
  );

/** What the root's record lists as written, in order; none when the record is missing or not ours. */
const readListed = async (root: string, record: string): Promise<readonly string[]> => {
  try {
    const parsed = RecordSchema.safeParse(JSON.parse(await readFile(join(root, record), 'utf8')));
    return parsed.success ? parsed.data.configs : [];
  } catch {
    return []; // no record yet, or one that is not ours: it lists nobody
  }
};

/**
 * The config files that share the root `root`: those its record (`record`, the engines' one unless named) lists that still exist.
 * A config that is gone drops out, so the folder it named stops being spared.
 */
export const listSharingConfigs = async (
  root: string,
  record: string = ENGINES_ROOT_RECORD_FILE,
): Promise<string[]> => {
  const listed = await readListed(root, record);
  const present = await Promise.all(listed.map(exists));
  return listed.filter((_, index) => present[index] === true);
};

/**
 * Lists `configFile` in the record `record` (the engines' one unless named) of `root` (written atomically, so a second studio reads
 * the old list or the whole new one), and drops the ones that are gone. Called at each start of a studio for the root it uses and
 * when an update switches it there; nothing is written when the list already is the right one.
 */
export const registerSharingConfig = async (
  root: string,
  configFile: string,
  record: string = ENGINES_ROOT_RECORD_FILE,
): Promise<void> =>
  inTurn(root, record, async () => {
    const present = await listSharingConfigs(root, record);
    const own = keyOf(configFile);
    const next = present.some((file) => keyOf(file) === own)
      ? present
      : [...present, resolve(configFile)];
    const before = await readListed(root, record);
    if (next.length === before.length && next.every((file, index) => file === before[index])) {
      return;
    }
    // a root this record makes is Onart's: marked like every folder Onart makes, so the uninstall may take it whole
    await ownedFolder(root);
    await writeAtomic(join(root, record), `${JSON.stringify({ configs: next }, null, 2)}\n`);
  });

/**
 * Takes `configFile` out of the record `record` of `root` (the studio left the folder: a move, a typed folder), dropping the ones
 * that are gone too. A record that lists nobody then is deleted, so the folder it stood in can go as an empty one; a record that
 * does not list the config is left as it is.
 */
export const unregisterSharingConfig = async (
  root: string,
  configFile: string,
  record: string = ENGINES_ROOT_RECORD_FILE,
): Promise<void> =>
  inTurn(root, record, async () => {
    const own = keyOf(configFile);
    if (!(await readListed(root, record)).some((file) => keyOf(file) === own)) {
      return;
    }
    const next = (await listSharingConfigs(root, record)).filter((file) => keyOf(file) !== own);
    await (next.length === 0
      ? rm(join(root, record), { force: true })
      : writeAtomic(join(root, record), `${JSON.stringify({ configs: next }, null, 2)}\n`));
  });
