/**
 * `validate <id>`: the entry's graph, built for the default job and for each variant of each role, is sent to
 * the sandbox engine (`POST /prompt`) over a model folder of zero-byte placeholder files with the entry's names. Pass = the engine
 * accepted every prompt with no `node_errors`, so combo lists, types and links were checked for real. No model is downloaded and
 * no GPU is used; execution that starts afterwards fails at the first loader, harmlessly.
 */
import { resolveModelFiles, variantFileName } from '../../packages/contracts/src/index.ts';
import { makeTemplateAdapter } from '../../adapters/comfy-template/src/adapter.ts';
import { defaultJob } from '../../adapters/comfy-template/src/fixtures/jobs.ts';
import {
  promptVerdict,
  startSandbox,
} from '../../packages/infra/src/engine/install/node-sandbox.ts';

import type { TemplateEntry } from '../../packages/contracts/src/index.ts';
import type { SandboxOptions } from '../../packages/infra/src/engine/install/node-sandbox.ts';

/** The placeholder paths (`<folder>/<name>`) of every variant of every role. */
export function placeholdersOf(entry: TemplateEntry): string[] {
  return Object.values(entry.manifest.sources ?? {}).flatMap((role) =>
    role.variants.map((variant) => `${role.folder}/${variantFileName(variant)}`),
  );
}

/** The jobs to validate: the default one, then each non-default variant swapped in alone. */
export function validationJobs(
  entry: TemplateEntry,
): { label: string; chosen: Record<string, string> }[] {
  const jobs = [{ label: 'default', chosen: {} as Record<string, string> }];
  for (const [role, source] of Object.entries(entry.manifest.sources ?? {})) {
    for (const variant of source.variants.filter((one) => one.id !== source.default)) {
      jobs.push({ label: `${role}/${variant.id}`, chosen: { [role]: variant.id } });
    }
  }
  return jobs;
}

/** Validates an entry in a sandbox engine; returns one line per problem (empty = every prompt accepted). */
export async function validateEntry(
  entry: TemplateEntry,
  options: SandboxOptions & { readonly out: (line: string) => void },
): Promise<string[]> {
  const sandbox = await startSandbox({ ...options, placeholders: placeholdersOf(entry) });
  const problems: string[] = [];
  try {
    const adapter = makeTemplateAdapter(entry);
    for (const job of validationJobs(entry)) {
      const files = resolveModelFiles(entry.manifest, job.chosen);
      const built = adapter.buildJob(
        defaultJob(entry.manifest, files === undefined ? {} : { files }),
      );
      const verdict = promptVerdict(await sandbox.prompt(built.payload));
      options.out(`  ${job.label}: ${verdict.length === 0 ? 'accepted' : 'REFUSED'}`);
      problems.push(...verdict.map((line) => `${job.label}: ${line}`));
    }
  } finally {
    options.out(
      `stopping the sandbox engine (launcher ${String(sandbox.pids.launcher)}, interpreter ${String(sandbox.pids.engine)})`,
    );
    await sandbox.stop();
  }
  return problems;
}
