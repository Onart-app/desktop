/**
 * `GET /metrics`: the layout the page has now. `Page.getLayoutMetrics` (CSS viewport,
 * content size, scroll), the device pixel ratio, the focused element's path and the route read
 * through one fixed expression of ours (no caller code runs), plus the window's own facts.
 */
import { asRecord, fieldOf, numberOf, textOf } from '../values.ts';

import type { AgentWindowState } from '../../ports.ts';
import type { CdpSession } from './session.ts';
import type { ViewportState } from './viewport.ts';

/** What the page itself tells (one `Runtime.evaluate`, a fixed expression). */
const PAGE_FACTS = `(() => {
  const path = (el) => {
    const parts = [];
    for (let at = el; at && at.nodeType === 1 && parts.length < 8; at = at.parentElement) {
      parts.unshift(at.tagName.toLowerCase() + (at.id ? '#' + at.id : ''));
    }
    return parts.join(' > ');
  };
  const active = document.activeElement;
  return {
    devicePixelRatio: window.devicePixelRatio,
    activeElement: active && active !== document.body ? path(active) : null,
    route: { href: location.href, pathname: location.pathname, hash: location.hash },
    focused: document.hasFocus(),
  };
})()`;

/** The answer of `/metrics`. */
export interface Metrics {
  readonly viewport: {
    readonly width: number;
    readonly height: number;
    readonly scrollX: number;
    readonly scrollY: number;
  };
  readonly content: { readonly width: number; readonly height: number };
  readonly devicePixelRatio: number;
  readonly activeElement: string | null;
  readonly route: { readonly href: string; readonly pathname: string; readonly hash: string };
  readonly documentFocused: boolean;
  readonly emulation: { readonly kind: ViewportState['kind']; readonly phone: boolean };
  readonly window: AgentWindowState;
}

/** Reads the metrics; rejects when the protocol does. */
export const readMetrics = async (
  cdp: CdpSession,
  windowState: AgentWindowState,
  viewport: ViewportState,
): Promise<Metrics> => {
  const layout = await cdp.send('Page.getLayoutMetrics');
  const evaluated = await cdp.send('Runtime.evaluate', {
    expression: PAGE_FACTS,
    returnByValue: true,
  });
  const facts = asRecord(fieldOf(fieldOf(evaluated, 'result'), 'value'));
  const visual = asRecord(fieldOf(layout, 'cssVisualViewport'));
  const content = asRecord(fieldOf(layout, 'cssContentSize'));
  const route = asRecord(facts.route);
  return {
    viewport: {
      width: numberOf(visual.clientWidth),
      height: numberOf(visual.clientHeight),
      scrollX: numberOf(visual.pageX),
      scrollY: numberOf(visual.pageY),
    },
    content: { width: numberOf(content.width), height: numberOf(content.height) },
    devicePixelRatio: numberOf(facts.devicePixelRatio),
    activeElement: textOf(facts.activeElement) || null,
    route: { href: textOf(route.href), pathname: textOf(route.pathname), hash: textOf(route.hash) },
    documentFocused: facts.focused === true,
    emulation: { kind: viewport.kind, phone: viewport.phone },
    window: windowState,
  };
};
