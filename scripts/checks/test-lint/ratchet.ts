/**
 * The frame of a test-lint rule: the rule's own code finds the faults of one test file and hands them over; the frame holds
 * them against the list of today's faults (`baseline.ts`). Within the list nothing is reported; above it every fault of the file
 * is, with the count; below it the frame says on stderr how to lower the list.
 */
import { relative } from 'node:path';

import { readBaseline, REPO_ROOT, REWRITE_COMMAND, standing } from './baseline.ts';

import type { Node } from './ast.ts';
import type { Baseline } from './baseline.ts';
import type { Rule } from 'eslint';

/** What a rule says about itself and how it finds its faults. */
interface Spec {
  /** One line for the rule's documentation. */
  readonly description: string;
  /** What is wrong with each fault, said to the author: what to do instead. */
  readonly what: string;
  /** The rule's listeners; `fault(node)` records one fault at `node`. */
  readonly listeners: (context: Rule.RuleContext, fault: (node: Node) => void) => Rule.RuleListener;
}

/** The rule's option: `baseline` replaces the list file (tests, and the guard's own count with `{}`). */
interface Options {
  readonly baseline?: Baseline;
}

let told = false;

/** Tells that a file's count fell, with the command that records it (once per run). */
const tellLower = (file: string, rule: string, count: number, allowed: number): void => {
  process.stderr.write(
    `test-lint/${rule}: ${file} has ${String(count)}, the list ${String(allowed)}.${told ? '' : ` Lower the list: ${REWRITE_COMMAND}`}\n`,
  );
  told = true;
};

/** A rule module from its name and spec, held against the list. */
export const ratcheted = (name: string, spec: Spec): Rule.RuleModule => ({
  meta: {
    type: 'problem',
    docs: { description: spec.description },
    schema: [
      { type: 'object', properties: { baseline: { type: 'object' } }, additionalProperties: false },
    ],
    messages: {
      fresh: '{{what}}',
      higher:
        "{{what}} This file has {{count}} of them and the list of today's faults allows {{allowed}}: the list only shrinks.",
    },
  },
  create(context) {
    const faults: Node[] = [];
    const listeners = spec.listeners(context, (node) => faults.push(node));
    const own = listeners['Program:exit'] as ((node: unknown) => void) | undefined;
    return {
      ...listeners,
      'Program:exit'(node: unknown) {
        own?.(node);
        const file = relative(REPO_ROOT, context.filename).replaceAll('\\', '/');
        const options = context.options[0] as Options | undefined;
        const listed = (options?.baseline ?? readBaseline())[file];
        const allowed = listed?.[name] ?? 0;
        const count = faults.length;
        const state = standing(count, allowed);
        if (state === 'lower') tellLower(file, name, count, allowed);
        if (state !== 'higher') return;
        const messageId = allowed === 0 ? 'fresh' : 'higher';
        for (const fault of faults) {
          context.report({
            node: fault as unknown as Rule.Node,
            messageId,
            data: { what: spec.what, count: String(count), allowed: String(allowed) },
          });
        }
      },
    };
  },
});
