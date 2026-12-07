import { readFile } from 'node:fs/promises';

import { locateStudio } from '../studio-client.ts';

import type { ToolContext } from './tool-context.ts';
import type { CallToolResult } from '@modelcontextprotocol/server';

/** The most images one result carries. */
export const MAX_PREVIEWS = 4;
/** The preview size asked of the studio's cache (a `PREVIEW_SIZES` entry). */
const PREVIEW_WIDTH = 768;
/** The bound of fetching one preview. */
const FETCH_TIMEOUT_MS = 10_000;

type Fetch = typeof fetch;

/** The ids of the frames a result holds: its `frames` list, or the frame itself (`frames get`). */
export function frameIdsOf(structured: unknown): string[] {
  if (typeof structured !== 'object' || structured === null) {
    return [];
  }
  const record = structured as Record<string, unknown>;
  const list = Array.isArray(record.frames) ? record.frames : [record];
  return list.flatMap((item) => {
    const id = (item as { id?: unknown } | null)?.id;
    return typeof id === 'string' && id.startsWith('frm_') ? [id] : [];
  });
}

/**
 * Appends up to `MAX_PREVIEWS` frames of `result` as `image` blocks (WebP, 768 px, from the studio's
 * `GET /files/<id>?w=768`) after its text block. More frames: the first four, and a text line says so.
 * A fetch that fails drops that image and adds a line; the result itself is never failed. An
 * error result and one without frames pass through.
 */
export async function withPreviews(
  result: CallToolResult,
  tool: ToolContext,
  fetchImpl: Fetch = fetch,
): Promise<CallToolResult> {
  const ids = frameIdsOf(result.structuredContent);
  if (result.isError === true || ids.length === 0) {
    return result;
  }
  const base = await locateStudio(tool.io.env, tool.io.dataDir);
  if (base === undefined) {
    return result;
  }
  const shown = ids.slice(0, MAX_PREVIEWS);
  const content: CallToolResult['content'] = [...result.content];
  if (ids.length > shown.length) {
    content.push({
      type: 'text',
      text: `Previews: the first ${String(shown.length)} of ${String(ids.length)} frames; ask frames get with preview for the others.`,
    });
  }
  const fetched = await Promise.all(
    shown.map((id) => fetchPreview(base, id, tool.signal, fetchImpl)),
  );
  for (const one of fetched) {
    content.push(typeof one === 'string' ? { type: 'text', text: one } : { type: 'image', ...one });
  }
  return { ...result, content };
}

/** One image block's data, or the line that says why there is none. */
async function fetchPreview(
  base: string,
  id: string,
  signal: AbortSignal,
  fetchImpl: Fetch,
): Promise<{ data: string; mimeType: string } | string> {
  try {
    const response = await fetchImpl(`${base}/files/${id}?w=${String(PREVIEW_WIDTH)}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]),
    });
    if (!response.ok) {
      return `Preview of ${id} unavailable (HTTP ${String(response.status)}).`;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    return { data: bytes.toString('base64'), mimeType: 'image/webp' };
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    return `Preview of ${id} unavailable (${error instanceof Error ? error.message : String(error)}).`;
  }
}

type ReadImage = (path: string) => Promise<Buffer>;

/** The largest sheet sent as an image: clients and the model API refuse images over about 5 MB, and base64 adds a third. */
export const MAX_SHEET_BYTES = 3_500_000;

/** The answer of a result as an object: its `structuredContent`, else the JSON of its first text block (the `onart` tool sends only that). */
function answerOf(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) {
    return result.structuredContent;
  }
  const first = result.content[0];
  try {
    return first?.type === 'text' ? JSON.parse(first.text) : undefined;
  } catch {
    // plain text (help, the guide): no sheet in it
    return undefined;
  }
}

/** The file the `onart sheet` command's short answer names (the caller's own, written a moment ago), when it holds one. */
function sheetFileOf(result: CallToolResult): string | undefined {
  const file = (answerOf(result) as { file?: unknown } | null | undefined)?.file;
  return typeof file === 'string' ? file : undefined;
}

/**
 * Appends the contact sheet `frames {action: sheet}` made as an `image` block (PNG) after its text block: from the bytes the
 * command carried (`image`), else, for the `onart` tool whose answer is text, from the file the answer names (`--out`, the
 * agent's own). Bytes over `MAX_SHEET_BYTES` or a file that cannot be read add a line instead; the result itself is never
 * failed. An error result passes through.
 */
export async function withSheet(
  result: CallToolResult,
  image: Uint8Array | undefined,
  read: ReadImage = readFile,
): Promise<CallToolResult> {
  if (result.isError === true) {
    return result;
  }
  try {
    const file = image === undefined ? sheetFileOf(result) : undefined;
    const bytes = image ?? (file === undefined ? undefined : await read(file));
    if (bytes === undefined) {
      return result;
    }
    if (bytes.length > MAX_SHEET_BYTES) {
      const megabytes = (bytes.length / 1_000_000).toFixed(1);
      return {
        ...result,
        content: [
          ...result.content,
          {
            type: 'text',
            text: `Sheet image unavailable (too large: ${megabytes} MB; save it with out and open the file).`,
          },
        ],
      };
    }
    return {
      ...result,
      content: [
        ...result.content,
        { type: 'image', data: Buffer.from(bytes).toString('base64'), mimeType: 'image/png' },
      ],
    };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return {
      ...result,
      content: [...result.content, { type: 'text', text: `Sheet image unavailable (${why}).` }],
    };
  }
}
