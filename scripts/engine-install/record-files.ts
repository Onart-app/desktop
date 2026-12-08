/**
 * `node scripts/engine-install.ts --record-files`: at a bump of ComfyUI or a node pack, downloads each archive named in
 * `engines/comfy/engine-pins.json` once, unpacks it with Windows' `tar.exe`, and writes what it unpacked to as the source's file
 * list (`engines/comfy/files/<commit12>.json`: each file's path, size and sha256) and the archive's own sha256 and size back
 * into the pins file. The installer then accepts an archive only when every file it unpacks is one of those listed.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  EnginePinsSchema,
  fileListFile,
  hashTree,
  PINS_FILE,
  unpackCommand,
} from '../../packages/infra/src/engine/install/index.ts';
import { nodeFetch } from '../../packages/infra/src/models/node-fetch.ts';

import type { FileList, RunCommand } from '../../packages/infra/src/engine/install/index.ts';

/**
 * Downloads an archive not pinned yet (its sha256 and size are what this recording writes into the pins), whole, to `file`: the one
 * fetch outside the studio's chain, for a pin made at development time and never run by the product.
 */
const fetchUnpinned = async (
  fetcher: typeof fetch,
  url: string,
  file: string,
): Promise<{ sha256: string; size: number }> => {
  const response = await fetcher(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${String(response.status)}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(file, bytes);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
};

/** What the recording needs from the machine. */
export interface RecordDeps {
  /** `engines/comfy`: where the pins file and the `files` folder are. */
  readonly resources: string;
  /** A scratch folder under `.cache`, made and removed here. */
  readonly work: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly run: RunCommand;
  /** The archives' fetch (default `nodeFetch`). */
  readonly fetch?: typeof fetch;
  readonly out: (line: string) => void;
}

/** One source of the pins file, as far as the recording reads and writes it. */
interface Recorded {
  readonly label: string;
  readonly source: { repo: string; commit: string; url: string; sha256: string; size: number };
}

/** The file list of an unpacked tree, in path order. */
const listOf = async (commit: string, tree: string): Promise<FileList> => ({
  commit,
  files: [...(await hashTree(tree))]
    .map(([path, facts]) => ({ path, size: facts.size, sha256: facts.sha256 }))
    .sort((a, b) => (a.path < b.path ? -1 : 1)),
});

/** Records every source of the pins file; returns the number of files listed. */
export const recordFiles = async (deps: RecordDeps): Promise<number> => {
  const pinsFile = join(deps.resources, PINS_FILE);
  const pins = EnginePinsSchema.parse(JSON.parse(await readFile(pinsFile, 'utf8')));
  const sources: Recorded[] = [
    { label: 'ComfyUI', source: pins.comfyui },
    ...pins.packs.map((pack) => ({ label: pack.name, source: pack })),
  ];
  const env = Object.fromEntries(
    Object.entries(deps.env).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
  let total = 0;
  await rm(deps.work, { recursive: true, force: true });
  try {
    await mkdir(join(deps.resources, 'files'), { recursive: true });
    for (const { label, source } of sources) {
      const folder = join(deps.work, source.commit.slice(0, 12));
      await mkdir(folder, { recursive: true });
      const archive = join(folder, 'archive.tar.gz');
      deps.out(`- ${label} ${source.commit.slice(0, 8)}: downloading ${source.url}`);
      const got = await fetchUnpinned(deps.fetch ?? nodeFetch, source.url, archive);
      const tar = await unpackCommand(archive, join(folder, 'tree'), source);
      const result = await deps.run({ ...tar, cwd: folder, env });
      if (result.code !== 0)
        throw new Error(`tar.exe failed for ${label}: ${result.stderr.trim()}`);
      const list = await listOf(source.commit, join(folder, 'tree'));
      await mkdir(join(deps.resources, 'files'), { recursive: true });
      await writeFile(
        join(deps.resources, fileListFile(source.commit)),
        `${JSON.stringify(list, null, 2)}\n`,
      );
      Object.assign(source, got);
      total += list.files.length;
      deps.out(
        `  ${String(list.files.length)} files, archive ${String(got.size)} bytes sha256 ${got.sha256}`,
      );
    }
    await writeFile(pinsFile, `${JSON.stringify(pins, null, 2)}\n`);
  } finally {
    await rm(deps.work, { recursive: true, force: true });
  }
  return total;
};
