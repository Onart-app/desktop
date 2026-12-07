import { parseArgs } from 'node:util';

import {
  AppError,
  isLlmPort,
  isReservedPort,
  LLM_PORT_MESSAGE,
  RESERVED_PORT_MESSAGE,
} from '@onart/contracts';
import { z } from 'zod';

import type { ConfigOverrides } from './config.ts';

const USAGE = 'usage: main.ts [--data-dir <dir>] [--port <n>]';

const PortFlagSchema = z.coerce.number<string>().pipe(
  z
    .int()
    .min(0)
    .max(65_535)
    .refine((port) => !isReservedPort(port), RESERVED_PORT_MESSAGE)
    .refine((port) => !isLlmPort(port), LLM_PORT_MESSAGE),
);

/** Parses the server's flags (`--data-dir`, `--port`) into config overrides. */
export const parseServerArgs = (argv: readonly string[]): ConfigOverrides => {
  let values: { 'data-dir'?: string; port?: string };
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: { 'data-dir': { type: 'string' }, port: { type: 'string' } },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new AppError('INVALID_INPUT', `${reason}\n${USAGE}`);
  }
  const overrides: ConfigOverrides = {};
  if (values['data-dir'] !== undefined) {
    overrides.dataDir = values['data-dir'];
  }
  if (values.port !== undefined) {
    const port = PortFlagSchema.safeParse(values.port);
    if (!port.success) {
      throw new AppError('INVALID_INPUT', `--port ${values.port}: ${z.prettifyError(port.error)}`);
    }
    overrides.port = port.data;
  }
  return overrides;
};
