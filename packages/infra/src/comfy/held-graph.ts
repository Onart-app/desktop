import { createHash } from 'node:crypto';

import {
  AppError,
  BUILT_IN_FILES,
  canonicalJson,
  MemoryPartKeySchema,
  PreviewDecoderNameSchema,
  swapForGguf,
} from '@onart/contracts';
import { z } from 'zod';

import { engineUnreachable } from './comfy-errors.ts';
import { comfyCall } from './comfy-http.ts';

import type { Engine, EngineSupervisor } from '@onart/core';
import type { LoaderRow, LoaderTable, MemoryPartKey } from '@onart/contracts';

// The model parts Onart holds in ComfyUI. A loader the node list
// says holds (`LoaderTable`, derived by contracts' `loaderTableOf`) becomes an `OnartHeld` lookup by key, so a part is read
// from disk once, by `OnartLoad`, and ComfyUI never reads it again on its own. The key is computed here from the loader's
// literal inputs, the same way for the job's graph and the load graph, so «what a model needs» and «what a job asks for» agree
// by construction. A loader that takes a link at its load is the engine's own and stays in the graph.

/** The port's part type, read off the `Engine` port (core does not re-export it by name). */
export type EnginePart = ReturnType<NonNullable<Engine['parts']>>[number];
/** The place a part is loaded to. */
export type EnginePlace = Parameters<NonNullable<Engine['hold']>>[1];
/** What the engine holds and measures now. */
export type EngineMemory = Awaited<ReturnType<NonNullable<Engine['memory']>>>;

/** A literal input of a loader: a value, not a link to another node. */
type Literal = string | number | boolean;

/**
 * A part as infra knows it: the port's `EnginePart` plus the loader's literal inputs, which `OnartLoad` needs to call
 * the loader's own code. Memoised by the engine, since the port hands a part back to `hold` without them.
 */
export interface PartSpec extends EnginePart {
  readonly inputs: Readonly<Record<string, Literal>>;
}

/** The class of the one node that stands for every held loader in a job's graph. */
const HELD_NODE = 'OnartHeld';

/** The LoRA file input: a LoRA patches a clone of the held model and the panel shows it, so it needs no word of its own. */
const LORA_INPUT = 'lora_name';

const NodeSchema = z.object({ class_type: z.string(), inputs: z.record(z.string(), z.unknown()) });

const isLiteral = (value: unknown): value is Literal =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

/** A graph entry read as far as the rewrite needs it; an entry that is not a node is left alone. */
const asNode = (value: unknown): z.infer<typeof NodeSchema> | undefined => {
  const parsed = NodeSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
};

/** What `makeHeldGraph` reads a job's graph with, over one loader table. */
export interface HeldGraph {
  /**
   * The part a held loader of `classType` with these literal inputs is, or undefined when the class does not hold. The key is
   * `<role>:<16 hex>`: the first 16 hex digits of the sha1 of the class and the canonical JSON of the literal inputs.
   */
  heldPartOf: (
    classType: string,
    literal: Readonly<Record<string, Literal>>,
  ) => PartSpec | undefined;
  /**
   * The parts a graph loads, one per distinct key, sorted by key so the list does not depend on the order of the graph's
   * entries. An `OnartCutout` node counts too (its `mode` is its part's input), though the graph keeps the node as it is.
   */
  partsOf: (graph: Record<string, unknown>) => PartSpec[];
  /**
   * The job's graph with every held loader as an `OnartHeld` node: the same entry id, its one input `key`, and nothing else
   * (the downstream links are untouched). The loader's literal inputs go with it: the part was loaded by `OnartLoad` with
   * the same inputs, under the same key. A loader that is the engine's own stays. Returns a new graph; the argument is left alone.
   */
  heldGraph: (graph: Record<string, unknown>) => Record<string, unknown>;
  /**
   * The files the engine's own loaders of the graph read inside the job (a loader that takes a link at its load cannot be
   * held), each once, in the graph's order. A LoRA is left out: it patches a clone and the panel shows it.
   */
  ownFiles: (graph: Record<string, unknown>) => string[];
}

const keyOf = (
  role: string,
  classType: string,
  literal: Readonly<Record<string, Literal>>,
): MemoryPartKey => {
  const hash = createHash('sha1').update(classType).update(canonicalJson(literal)).digest('hex');
  return MemoryPartKeySchema.parse(`${role}:${hash.slice(0, 16)}`);
};

/** The part of a held row for these literals; the file is its file inputs' values, for the tooltip. */
const specFromRow = (
  classType: string,
  row: LoaderRow,
  literal: Readonly<Record<string, Literal>>,
): PartSpec => {
  const file = row.files
    .map((name) => literal[name])
    .filter((value): value is string => typeof value === 'string')
    .join(', ');
  return {
    key: keyOf(row.role, classType, literal),
    role: row.role,
    class: classType,
    ...(file === '' ? {} : { file }),
    inputs: literal,
  };
};

/**
 * Reads a graph over `table`. A held loader whose input is a link (a primitive or a string node) cannot be keyed by its
 * literals: it throws `INTERNAL` rather than share a key with another model (`OnartCutout`'s `image` is its picture, not a
 * key input). A class the table does not name is left alone.
 */
export const makeHeldGraph = (table: LoaderTable): HeldGraph => {
  const rowOf = (classType: string, side: LoaderRow['side']): LoaderRow | undefined => {
    const row = Object.hasOwn(table, classType) ? table[classType] : undefined;
    return row?.side === side ? row : undefined;
  };
  const specOf = (classType: string, inputs: Record<string, unknown>): PartSpec | undefined => {
    const row = rowOf(classType, 'hold');
    const noFile = BUILT_IN_FILES[classType] ?? [];
    if (
      row === undefined ||
      Object.values(inputs).some((value) => noFile.includes(String(value)))
    ) {
      return undefined;
    }
    const linked = Object.entries(inputs)
      .filter(([, value]) => !isLiteral(value))
      .map(([name]) => name);
    if (linked.length > 0 && row.kept !== true) {
      throw new AppError(
        'INTERNAL',
        `${classType} takes ${linked.join(', ')} from a link: its model part cannot be keyed`,
      );
    }
    return specFromRow(
      classType,
      row,
      Object.fromEntries(
        Object.entries(inputs).filter((entry): entry is [string, Literal] => isLiteral(entry[1])),
      ),
    );
  };
  // the one place a loader meets its GGUF twin: every reading below (a job's graph, the parts, the files) sees the swapped class
  const read = (graph: Record<string, unknown>) =>
    Object.entries(graph).map(([id, value]) => {
      const first = asNode(value);
      const node = first && swapForGguf(first, table);
      return {
        id,
        value: node === first ? value : node,
        node,
        spec: node && specOf(node.class_type, node.inputs),
      };
    });
  return {
    heldPartOf: (classType, literal) => {
      const row = rowOf(classType, 'hold');
      return row === undefined ? undefined : specFromRow(classType, row, literal);
    },
    partsOf: (graph) => {
      const found = new Map<MemoryPartKey, PartSpec>();
      for (const { spec } of read(graph)) {
        if (spec !== undefined && !found.has(spec.key)) {
          found.set(spec.key, spec);
        }
      }
      return [...found.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    },
    heldGraph: (graph) =>
      Object.fromEntries(
        read(graph).map(({ id, value, node, spec }) => [
          id,
          node !== undefined && spec !== undefined && rowOf(node.class_type, 'hold')?.kept !== true
            ? { class_type: HELD_NODE, inputs: { key: spec.key } }
            : value,
        ]),
      ),
    ownFiles: (graph) => {
      const files = read(graph).flatMap(({ node }) => {
        const row = node && rowOf(node.class_type, 'own');
        return node === undefined || row === undefined
          ? []
          : row.files
              .filter((name) => name !== LORA_INPUT)
              .map((name) => node.inputs[name])
              .filter((one): one is string => typeof one === 'string');
      });
      return [...new Set(files)];
    },
  };
};

const HeldSchema = z.object({
  key: MemoryPartKeySchema,
  class: z.string(),
  sizeBytes: z.int().nonnegative(),
  vramBytes: z.int().nonnegative(),
  /** A part with no patcher: it rests in RAM and the engine's memory never moves its weights. */
  rests: z.boolean().optional(),
  /**
   * The latent format of a held diffusion model: the engine's own name for its preview decoder (null: it has none). One the studio
   * cannot read (a name outside the contract's shape) reads as unknown, so it never fails the memory reply nor reaches `models.list`.
   */
  latent: z
    .object({
      decoder: PreviewDecoderNameSchema.nullable(),
      rgb: z.boolean(),
      factor: z.int().positive(),
    })
    .optional()
    .catch(undefined),
});
const UntrackedSchema = z.object({
  class: z.string(),
  file: z.string(),
  sizeBytes: z.int().nonnegative(),
  vramBytes: z.int().nonnegative(),
});
const LoadingSchema = z.object({
  key: MemoryPartKeySchema,
  phase: z.enum(['disk', 'vram']),
  doneBytes: z.int().nonnegative(),
  sizeBytes: z.int().nonnegative(),
});
const MemoryReplySchema = z.object({
  held: z.array(HeldSchema),
  untracked: z.array(UntrackedSchema),
  reservedBytes: z.int().nonnegative(),
  allocatedBytes: z.int().nonnegative(),
  loading: LoadingSchema.optional(),
});

/** `GET /onart/memory`'s answer as the engine's memory; anything else is `ENGINE_UNAVAILABLE`. */
export const parseMemoryReply = (body: unknown): EngineMemory => {
  const parsed = MemoryReplySchema.safeParse(body);
  if (!parsed.success) {
    throw engineUnreachable('GET /onart/memory answered something else');
  }
  return parsed.data;
};

/** `GET /onart/memory` as the engine's memory; the engine must be up (a read never starts it). */
export const readMemory = async (supervisor: EngineSupervisor): Promise<EngineMemory> => {
  const { state, port } = supervisor.status();
  if (state === 'stopped') {
    // no process, no part: a known answer, so the stub's reading beside it is not lost (a starting engine stays unknown)
    return { held: [], untracked: [], reservedBytes: 0, allocatedBytes: 0 };
  }
  if (state !== 'ready' || port === undefined) {
    throw engineUnreachable('the engine is not running');
  }
  const answer = await comfyCall(port, 'GET', '/onart/memory');
  if (answer.status !== 200) {
    throw engineUnreachable(`GET /onart/memory answered ${String(answer.status)}`);
  }
  return parseMemoryReply(answer.body);
};
