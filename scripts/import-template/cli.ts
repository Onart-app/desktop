/**
 * The command line of `scripts/import-template.ts`: `capture`, `survey`, `import <id>`, `refresh [<id>]`, `validate <id>`.
 * Dev-time only. Every command that makes files in the importer's folder (`.cache/tmp/import-template`: wheels, the sandbox
 * engine) removes it before it returns, unless `--keep-cache`; the sandbox engine is always stopped by its recorded PID first.
 */
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { TemplateEntrySchema } from '../../packages/contracts/src/index.ts';
import { makeFileHeaderReader } from '../../packages/infra/src/template-catalog/file-header.ts';
import { capture, fixturePath, fullFixturePath } from './capture.ts';
import { importEntry } from './import-entry.ts';
import { refreshSeed } from './refresh.ts';
import { runSurvey, surveyReport } from './survey.ts';
import { openStore } from './templates.ts';
import { validateEntry } from './validate.ts';
import { OLDER_WHEELS } from './wheels.ts';
import { readEntryJson } from './write.ts';

import type { ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type { ProcessInfo } from '../../packages/core/src/index.ts';
import type { RunCommand } from '../../packages/infra/src/engine/install/index.ts';
import type { FamilySearch, RepoLookup } from '../../packages/core/src/template-catalog/index.ts';

const COMMAND = 'node scripts/import-template.ts';
const USAGE = `usage: ${COMMAND} capture | survey | import <id> | refresh [<id>] | validate <id>   [--keep-cache]`;

/** What the CLI needs from the machine; tests pass fakes. */
export interface CliDeps {
  readonly repoDir: string;
  readonly fetch: typeof fetch;
  readonly run: RunCommand;
  readonly info: ProcessInfo;
  readonly lookup: RepoLookup;
  readonly search: FamilySearch;
  readonly systemRoot: string;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

/** The importer's own folder under `.cache/tmp`: wheels, the thumbnail scratch and the sandbox engines. */
export const workDirOf = (repoDir: string): string =>
  join(repoDir, '.cache', 'tmp', 'import-template');

async function loadFixture(repoDir: string): Promise<ObjectInfoFixture> {
  return JSON.parse(await readFile(fixturePath(repoDir), 'utf8')) as ObjectInfoFixture;
}

/** The engine's whole node list, of the version the importer's fixture was captured on: what the run-time build reads. */
async function loadNodeList(repoDir: string): Promise<ObjectInfoFixture> {
  const { comfyui } = await loadFixture(repoDir);
  return JSON.parse(await readFile(fullFixturePath(repoDir, comfyui), 'utf8')) as ObjectInfoFixture;
}

const wheelDeps = (deps: CliDeps) => ({
  fetch: deps.fetch,
  run: deps.run,
  systemRoot: deps.systemRoot,
});

const sandboxOptions = (deps: CliDeps, workDir: string) => ({
  repoDir: deps.repoDir,
  home: join(deps.repoDir, 'engines', 'comfy'),
  dir: join(workDir, `sandbox-${String(Date.now())}`),
  info: deps.info,
  log: deps.out,
  out: deps.out,
});

/** Dispatches one command. Returns the exit code. */
async function dispatch(command: string, id: string | undefined, deps: CliDeps): Promise<number> {
  const workDir = workDirOf(deps.repoDir);
  if (command === 'capture') {
    await capture(sandboxOptions(deps, workDir));
    return 0;
  }
  if (command === 'survey') {
    const store = await openStore(wheelDeps(deps), workDir);
    const lines = surveyReport(await runSurvey(store, await loadNodeList(deps.repoDir)));
    lines.forEach((line) => {
      deps.out(line);
    });
    return 0;
  }
  if (command === 'refresh') {
    const ids = await refreshSeed(
      { repoDir: deps.repoDir, fixture: await loadFixture(deps.repoDir), out: deps.out },
      id,
    );
    deps.out(
      ids.length === 0
        ? 'refresh: the seed equals its rebuild'
        : `refresh: rewrote ${ids.join(', ')}`,
    );
    return 0;
  }
  if (id === undefined) {
    deps.err(USAGE);
    return 2;
  }
  if (command === 'import') {
    const store = await openStore(wheelDeps(deps), workDir, OLDER_WHEELS);
    await importEntry(
      {
        repoDir: deps.repoDir,
        store,
        fixture: await loadFixture(deps.repoDir),
        lookup: deps.lookup,
        search: deps.search,
        header: makeFileHeaderReader(deps.fetch),
        scratch: workDir,
        out: deps.out,
      },
      id,
    );
    return 0;
  }
  const entry = TemplateEntrySchema.parse(await readEntryJson(deps.repoDir, id));
  const problems = await validateEntry(entry, sandboxOptions(deps, workDir));
  problems.forEach((line) => {
    deps.err(line);
  });
  deps.out(
    problems.length === 0
      ? `validate ${id}: the engine accepted every prompt`
      : `validate ${id}: refused`,
  );
  return problems.length === 0 ? 0 : 1;
}

/** Runs the CLI; returns the exit code (0 done, 1 failed or refused, 2 usage). */
export async function runCli(argv: readonly string[], deps: CliDeps): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: { 'keep-cache': { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const [command, id] = positionals;
  if (!['capture', 'survey', 'import', 'refresh', 'validate'].includes(command ?? '')) {
    deps.err(USAGE);
    return 2;
  }
  try {
    return await dispatch(command ?? '', id, deps);
  } catch (error) {
    deps.err(error instanceof Error ? error.message : String(error));
    return 1;
  } finally {
    if (!values['keep-cache']) {
      await rm(workDirOf(deps.repoDir), { recursive: true, force: true });
    }
  }
}
