import { readFile } from 'node:fs/promises';

import { resolvePathArg } from '@onart/contracts';

import type { PathContext } from '@onart/contracts';

/** What a text option (`--prompt` with `--prompt-file`) was given. */
export interface TextSources {
  /** The option's name without dashes, for messages: `prompt`, `negative`. */
  readonly name: string;
  readonly inline: string | undefined;
  /** A path, or `-` for stdin. */
  readonly file: string | undefined;
  /** The option that holds the path, without dashes, when it is not `<name>-file` (`boxes`, whose value is the file). */
  readonly fileOption?: string | undefined;
}

/** What reading a file needs besides its path. */
export interface TextReaders extends PathContext {
  readonly readStdin: (() => Promise<string>) | undefined;
}

const BOM = String.fromCodePoint(0xfeff);

/** File text as a prompt: a leading byte-order mark (PowerShell writes one) and the ends trimmed. */
const clean = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text).trim();

/**
 * The text of `--<name>` or `--<name>-file` (a path in any form, or `-` for stdin), trimmed;
 * undefined when neither was given. Non-Latin and long prompts belong in a file: a shell may
 * mangle them as an argument.
 * @throws {RangeError} when both were given, the file cannot be read or stdin is unavailable.
 */
export async function readText(
  { name, inline, file, fileOption = `${name}-file` }: TextSources,
  readers: TextReaders,
): Promise<string | undefined> {
  if (inline !== undefined && file !== undefined) {
    throw new RangeError(`Use either --${name} or --${fileOption}, not both`);
  }
  if (file === undefined) {
    return inline?.trim();
  }
  if (file === '-') {
    if (readers.readStdin === undefined) {
      throw new RangeError(`--${fileOption} - needs stdin, which is not available here`);
    }
    return clean(await readers.readStdin());
  }
  const { win } = resolvePathArg(file, readers);
  try {
    return clean(await readFile(win, 'utf8'));
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    throw new RangeError(
      `Cannot read --${fileOption} ${file}: ${typeof code === 'string' ? code : String(error)}`,
      { cause: error },
    );
  }
}
