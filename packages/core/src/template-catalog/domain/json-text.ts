/**
 * The text side of `JsonExtractString`, so the converter can fold the node to its value: the first JSON object in
 * a text, one key of it, and the text Python's `str()` makes of that value (the engine runs Python, and a template may read the
 * text back, e.g. a preset's dictionary after replacing its quotes).
 */

const PY_ESCAPES: Readonly<Record<string, string>> = { '\\': '\\\\', '\n': '\\n', '\t': '\\t' };

/** Python's `repr` of a string: single quotes, unless the text holds a single quote and no double one. */
function quoted(text: string): string {
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
  const escaped = text.replace(/[\\\n\t]/g, (one) => PY_ESCAPES[one] ?? one);
  return `${quote}${quote === "'" ? escaped.replaceAll("'", "\\'") : escaped}${quote}`;
}

/** Python's `repr` of a parsed JSON value. */
function repr(value: unknown): string {
  if (value === null) {
    return 'None';
  }
  if (typeof value === 'boolean') {
    return value ? 'True' : 'False';
  }
  if (typeof value === 'string') {
    return quoted(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(repr).join(', ')}]`;
  }
  if (typeof value === 'object') {
    return `{${Object.entries(value)
      .map(([key, one]) => `${quoted(key)}: ${repr(one)}`)
      .join(', ')}}`;
  }
  return typeof value === 'number' ? String(value) : JSON.stringify(value);
}

/** The end (exclusive) of the JSON object that starts at `start`, found by matching braces outside strings; `-1` if it never closes. */
function objectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let at = start; at < text.length; at += 1) {
    const char = text[at];
    if (inString) {
      if (char === '\\') {
        at += 1;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return at + 1;
      }
    }
  }
  return -1;
}

/**
 * What `JsonExtractString` answers: the key of the first valid JSON object in `text` as Python's `str()` shows it, `''` when the
 * key is absent or there is no object.
 */
export function extractJson(text: string, key: string): string {
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    const end = objectEnd(text, start);
    if (end < 0) {
      continue;
    }
    let data: unknown;
    try {
      data = JSON.parse(text.slice(start, end));
    } catch {
      // Not valid JSON from this brace: the engine tries the next one.
      continue;
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      continue;
    }
    const value = (data as Record<string, unknown>)[key];
    return value === undefined || value === null
      ? ''
      : typeof value === 'string'
        ? value
        : repr(value);
  }
  return '';
}
