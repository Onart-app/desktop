/**
 * Reading the page's boxes over the protocol: a selector to node ids, a node to its
 * box model, a box to a point a click lands on. Shared by `inspect`, `input` and the selector shot.
 * Node ids die with every `DOM.getDocument`, so each call here starts from a fresh document.
 */
import { asRecord, fieldOf, isFiniteNumber, listOf } from '../values.ts';

import type { AgentRect } from '../../ports.ts';
import type { CdpSession } from './session.ts';

/** The four box-model quads of a node as rectangles (CSS pixels, viewport coordinates). */
export interface BoxModel {
  readonly content: AgentRect;
  readonly padding: AgentRect;
  readonly border: AgentRect;
  readonly margin: AgentRect;
}

const QUADS = ['content', 'padding', 'border', 'margin'] as const;

const numbers = (value: unknown): number[] =>
  listOf(value).filter((item): item is number => typeof item === 'number');

/** The bounding rectangle of a quad `[x1, y1, x2, y2, x3, y3, x4, y4]`; undefined for a broken quad. */
export const quadRect = (quad: unknown): AgentRect | undefined => {
  const points = numbers(quad);
  if (points.length !== 8) return undefined;
  const xs = [0, 2, 4, 6].map((at) => points[at] ?? 0);
  const ys = [1, 3, 5, 7].map((at) => points[at] ?? 0);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

/** The centre of a rectangle. */
export const centreOf = (rect: AgentRect): { readonly x: number; readonly y: number } => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

const documentId = async (cdp: CdpSession): Promise<number> => {
  const nodeId = fieldOf(
    fieldOf(await cdp.send('DOM.getDocument', { depth: 0 }), 'root'),
    'nodeId',
  );
  if (typeof nodeId !== 'number') throw new Error('DOM.getDocument answered no root');
  return nodeId;
};

const positive = (id: unknown): id is number => typeof id === 'number' && id > 0;

/** The node ids matching `selector`: the first one, or up to `limit` with `all`. An empty list: no match. */
export const findNodes = async (
  cdp: CdpSession,
  selector: string,
  limit: number,
): Promise<readonly number[]> => {
  const root = await documentId(cdp);
  if (limit <= 1) {
    const found = fieldOf(
      await cdp.send('DOM.querySelector', { nodeId: root, selector }),
      'nodeId',
    );
    return positive(found) ? [found] : [];
  }
  const all = fieldOf(
    await cdp.send('DOM.querySelectorAll', { nodeId: root, selector }),
    'nodeIds',
  );
  return numbers(all).filter(positive).slice(0, limit);
};

const readModel = (model: Record<string, unknown>): BoxModel | undefined => {
  const rects = QUADS.map((name) => quadRect(model[name]));
  if (rects.some((rect) => rect === undefined)) return undefined;
  return Object.fromEntries(QUADS.map((name, at) => [name, rects[at]])) as unknown as BoxModel;
};

/** The box model of a node; undefined when it has no box (`display: none`, detached). */
export const boxModelOf = async (
  cdp: CdpSession,
  nodeId: number,
): Promise<BoxModel | undefined> => {
  try {
    return readModel(asRecord(fieldOf(await cdp.send('DOM.getBoxModel', { nodeId }), 'model')));
  } catch {
    return undefined;
  }
};

/** What looking for visible elements by their text found: how many, and the box of the one when there is exactly one. */
export interface TextMatches {
  readonly count: number;
  readonly rect?: AgentRect;
}

/**
 * The page script of {@link boxOfText}: the visible elements whose text holds `text` (case and runs of white space do
 * not count), keeping the innermost ones so a panel does not match for the button inside it. A single match is
 * scrolled into view and its box read after the scroll.
 */
const textScript = (text: string): string => `(() => {
  const norm = (value) => value.replace(/\\s+/g, ' ').trim().toLowerCase();
  const want = ${JSON.stringify(text.replace(/\s+/g, ' ').trim().toLowerCase())};
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const hits = [...document.querySelectorAll('body *')].filter(
    (el) => !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName) && shown(el) && norm(el.textContent || '').includes(want),
  );
  const inner = hits.filter((el) => !hits.some((other) => other !== el && el.contains(other)));
  if (inner.length !== 1) return { count: inner.length };
  inner[0].scrollIntoViewIfNeeded();
  const { x, y, width, height } = inner[0].getBoundingClientRect();
  return { count: 1, rect: { x, y, width, height } };
})()`;

const rectOf = (value: unknown): AgentRect | undefined => {
  const { x, y, width, height } = asRecord(value);
  return isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(width) && isFiniteNumber(height)
    ? { x, y, width, height }
    : undefined;
};

/** The visible elements whose text holds `text`: how many, and the border box of the only one. */
export const boxOfText = async (cdp: CdpSession, text: string): Promise<TextMatches> => {
  const answer = await cdp.send('Runtime.evaluate', {
    expression: textScript(text),
    returnByValue: true,
  });
  const found = asRecord(fieldOf(fieldOf(answer, 'result'), 'value'));
  const rect = rectOf(found.rect);
  return {
    count: typeof found.count === 'number' ? found.count : 0,
    ...(rect === undefined ? {} : { rect }),
  };
};

/** The border box of the first node matching `selector`, scrolled into view first; undefined when none or boxless. */
export const boxOfSelector = async (
  cdp: CdpSession,
  selector: string,
  scroll: boolean,
): Promise<AgentRect | undefined> => {
  const [nodeId] = await findNodes(cdp, selector, 1);
  if (nodeId === undefined) return undefined;
  if (scroll) await cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId }).catch(() => undefined);
  return (await boxModelOf(cdp, nodeId))?.border;
};
