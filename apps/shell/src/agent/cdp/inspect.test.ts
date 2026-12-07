import { describe, expect, it } from 'vitest';

import {
  HIDDEN_NODE,
  installMetricsFixture,
  installPageFixture,
  PANEL_NODE,
  PANEL_PROBE,
} from '../../testing/cdp-fixtures.ts';
import { createCdpSession } from './session.ts';
import { boxModelOf, findNodes, quadRect } from './dom.ts';
import { inspectNodes } from './inspect.ts';

import type { InspectedNode } from './inspect.ts';
import { readMetrics } from './metrics.ts';
import { createViewportState } from './viewport.ts';
import { fakeDebugger, visibleWindowState } from '../../testing/fakes-agent.ts';

const session = () => {
  const door = fakeDebugger();
  installPageFixture(door);
  installMetricsFixture(door);
  return { door, cdp: createCdpSession(door, { focusEmulation: false }) };
};

describe('dom helpers', () => {
  it('turns a quad into its bounding rectangle, and refuses a broken one', () => {
    expect(quadRect([10, 20, 110, 20, 110, 70, 10, 70])).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 50,
    });
    // A rotated box: the rectangle that holds it.
    expect(quadRect([5, 0, 10, 5, 5, 10, 0, 5])).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    expect(quadRect([1, 2, 3])).toBeUndefined();
    expect(quadRect('nope')).toBeUndefined();
  });

  it('finds the first match, many matches, and none', async () => {
    const { cdp } = session();
    expect(await findNodes(cdp, '.panel', 1)).toEqual([PANEL_NODE]);
    expect(await findNodes(cdp, '.item', 50)).toEqual([PANEL_NODE, HIDDEN_NODE]);
    expect(await findNodes(cdp, '.item', 1)).toEqual([]);
    expect(await findNodes(cdp, '.nothing', 1)).toEqual([]);
  });

  it('reads the four boxes of a node, and no box for display: none', async () => {
    const { cdp } = session();
    const box = await boxModelOf(cdp, PANEL_NODE);
    expect(box?.content).toEqual({ x: 10, y: 20, width: 100, height: 50 });
    expect(box?.margin).toEqual({ x: -3, y: 7, width: 126, height: 76 });
    expect(await boxModelOf(cdp, HIDDEN_NODE)).toBeUndefined();
  });
});

/** The first node `inspectNodes` describes; fails the test when there is none. */
const firstNode = async (
  cdp: ReturnType<typeof session>['cdp'],
  selector: string,
  props: readonly string[] = [],
): Promise<InspectedNode> => {
  const [node] = await inspectNodes(cdp, { selector, props, all: false });
  if (node === undefined) throw new Error(`no node for ${selector}`);
  return node;
};

describe('inspect', () => {
  it('describes a node: boxes, only the default styles, text and visibility', async () => {
    const { cdp, door } = session();
    const node = await firstNode(cdp, '.panel');
    expect(node.tag).toBe('div.panel');
    expect(node.box).toMatchObject({ border: { x: 1, y: 11, width: 118, height: 68 } });
    expect(node.rect).toEqual(PANEL_PROBE.rect);
    expect(node.text).toBe(PANEL_PROBE.text);
    expect(node.visible).toEqual({ inViewport: true, covered: false, coveredBy: null });
    // `cursor` is not in the default set; `display`, `gap`, `z-index` are.
    expect(node.styles).toEqual({
      display: 'grid',
      position: 'relative',
      color: 'rgb(230, 230, 230)',
      gap: '8px',
      'z-index': 'auto',
    });
    // The probe's object is released.
    expect(door.callsOf('Runtime.releaseObject')[0]?.params).toEqual({ objectId: 'obj-1' });
  });

  it('adds the asked styles, or every style with "*"', async () => {
    const { cdp } = session();
    expect((await firstNode(cdp, '.panel', ['cursor'])).styles.cursor).toBe('pointer');
    expect(Object.keys((await firstNode(cdp, '.panel', ['*'])).styles)).toHaveLength(6);
  });

  it('says a node is covered, and by what', async () => {
    const { cdp, door } = session();
    door.answer('Runtime.callFunctionOn', {
      result: { value: { ...PANEL_PROBE, coveredBy: 'div#modal.backdrop' } },
    });
    expect((await firstNode(cdp, '.panel')).visible).toEqual({
      inViewport: true,
      covered: true,
      coveredBy: 'div#modal.backdrop',
    });
  });

  it('describes a node without a box as box: null, and lists nothing for no match', async () => {
    const { cdp } = session();
    const nodes = await inspectNodes(cdp, { selector: '.item', props: [], all: true });
    expect(nodes).toHaveLength(2);
    expect(nodes[1]?.box).toBeNull();
    expect(await inspectNodes(cdp, { selector: '.nothing', props: [], all: false })).toEqual([]);
  });

  it('lets a selector the page cannot parse reject with the protocol message', async () => {
    const { cdp } = session();
    await expect(inspectNodes(cdp, { selector: 'bad(', props: [], all: false })).rejects.toThrow(
      'not a valid selector',
    );
  });
});

describe('metrics', () => {
  it('joins the layout metrics, the page facts and the window', async () => {
    const { cdp } = session();
    const state = createViewportState();
    const metrics = await readMetrics(cdp, visibleWindowState(), state);
    expect(metrics).toMatchObject({
      viewport: { width: 1440, height: 860, scrollX: 0, scrollY: 120 },
      content: { width: 1440, height: 2400 },
      devicePixelRatio: 1,
      activeElement: 'html > body > div#app > input#prompt',
      route: { hash: '#/kit', pathname: '/' },
      documentFocused: true,
      emulation: { kind: 'none', phone: false },
    });
    expect(metrics.window.mode).toBe('visible');
  });
});
