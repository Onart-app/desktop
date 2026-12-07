/** One of uv's summary lines: `Resolved 93 packages in 1.2s`, `Installed 93 packages in 4s`. */
export interface UvProgress {
  readonly phase: string;
  readonly count: number;
}

const SUMMARY = /^\s*(Resolved|Prepared|Installed|Uninstalled|Audited)\s+(\d+)\s+packages?\b/;

/**
 * Reads uv's stderr summary lines. uv prints no bars when `UV_NO_PROGRESS` is set, only these
 * and ` + name==version` lines, so the install reports them as its sub-step progress.
 */
export const parseUvProgress = (line: string): UvProgress | undefined => {
  const match = SUMMARY.exec(line);
  const phase = match?.[1];
  const count = match?.[2];
  return phase === undefined || count === undefined ? undefined : { phase, count: Number(count) };
};

/** A file uv starts to fetch (its size as it prints it) or finished fetching. */
export type UvDownload =
  | { readonly kind: 'start'; readonly name: string; readonly bytes: number }
  | { readonly kind: 'end'; readonly name: string };

const UNITS: Readonly<Record<string, number>> = {
  B: 1,
  KiB: 1024,
  MiB: 1024 ** 2,
  GiB: 1024 ** 3,
  KB: 1000,
  MB: 1000 ** 2,
  GB: 1000 ** 3,
};
const STARTED = /^\s*Downloading\s+(\S+).*\(([\d.]+)\s*(B|[KMG]i?B)\)\s*$/;
const ENDED = /^\s*Downloaded\s+(\S+)/;

/**
 * Reads the lines uv prints, bars off, when a file starts and ends: `Downloading torch (2.6GiB)` and `Downloaded torch`. uv prints
 * them for files of about a megabyte and more; a warm cache prints none.
 */
export const parseUvDownload = (line: string): UvDownload | undefined => {
  const started = STARTED.exec(line);
  const unit = started?.[3];
  if (started?.[1] !== undefined && started[2] !== undefined && unit !== undefined) {
    const factor = UNITS[unit];
    return factor === undefined
      ? undefined
      : { kind: 'start', name: started[1], bytes: Math.round(Number(started[2]) * factor) };
  }
  const ended = ENDED.exec(line)?.[1];
  return ended === undefined ? undefined : { kind: 'end', name: ended };
};

/**
 * Turns chunks of output into whole lines (`\n` or `\r\n`), keeping a partial line until its
 * end arrives. Call `flush` once the stream ends.
 */
export const makeLineSplitter = (
  onLine: (line: string) => void,
): { push: (chunk: string) => void; flush: () => void } => {
  let rest = '';
  return {
    push: (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) onLine(line.replace(/\r$/, ''));
    },
    flush: () => {
      if (rest !== '') onLine(rest.replace(/\r$/, ''));
      rest = '';
    },
  };
};
