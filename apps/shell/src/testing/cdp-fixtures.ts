/**
 * Hand-made DevTools-protocol answers for the agent API's tests, shaped after the
 * protocol's documentation, not recorded from a real Electron.
 * TODO(spike): record these from the real shell and replace the invented numbers;
 * the tests then say what a real page answers, not what we guessed.
 * Only test files import this file.
 */
import { fakePng } from './fakes-agent.ts';

import type { FakeDebugger } from './fakes-agent.ts';

/** A node `.panel` with a 100 x 50 content box at (10, 20) inside 8 px padding, 1 px border, 4 px margin. */
export const PANEL_NODE = 7;
/** A node `.hidden` that is `display: none`: it has no box model. */
export const HIDDEN_NODE = 8;

const quad = (x: number, y: number, width: number, height: number): number[] => [
  x,
  y,
  x + width,
  y,
  x + width,
  y + height,
  x,
  y + height,
];

const NODE_OF: Readonly<Record<string, number>> = { '.panel': PANEL_NODE, '.hidden': HIDDEN_NODE };

/** The computed styles of `.panel`, in the order and shape of `CSS.getComputedStyleForNode`. */
const PANEL_STYLES = [
  { name: 'display', value: 'grid' },
  { name: 'position', value: 'relative' },
  { name: 'color', value: 'rgb(230, 230, 230)' },
  { name: 'gap', value: '8px' },
  { name: 'cursor', value: 'pointer' },
  { name: 'z-index', value: 'auto' },
];

/** What the probe function returns for `.panel` when nothing covers it. */
export const PANEL_PROBE = {
  tag: 'div.panel',
  rect: { x: 10, y: 20, width: 100, height: 50 },
  text: 'Параметри',
  inViewport: true,
  coveredBy: null,
};

/** Installs the answers of a page with `.panel` (box, styles, probe) and `.hidden` on `door`. */
export const installPageFixture = (door: FakeDebugger): void => {
  door.answer('DOM.getDocument', { root: { nodeId: 1, backendNodeId: 1, nodeType: 9 } });
  door.answerWith('DOM.querySelector', (params) => {
    const selector = String(params?.selector);
    if (selector === 'bad(')
      throw new Error(`DOM.querySelector: "${selector}" is not a valid selector.`);
    return { nodeId: NODE_OF[selector] ?? 0 };
  });
  door.answerWith('DOM.querySelectorAll', (params) =>
    String(params?.selector) === '.item' ? { nodeIds: [PANEL_NODE, HIDDEN_NODE] } : { nodeIds: [] },
  );
  door.answer('DOM.scrollIntoViewIfNeeded', {});
  door.answerWith('DOM.getBoxModel', (params) => {
    if (params?.nodeId === HIDDEN_NODE) throw new Error('Could not compute box model.');
    return {
      model: {
        content: quad(10, 20, 100, 50),
        padding: quad(2, 12, 116, 66),
        border: quad(1, 11, 118, 68),
        margin: quad(-3, 7, 126, 76),
        width: 100,
        height: 50,
      },
    };
  });
  door.answer('CSS.getComputedStyleForNode', { computedStyle: PANEL_STYLES });
  door.answer('DOM.resolveNode', {
    object: { type: 'object', subtype: 'node', objectId: 'obj-1' },
  });
  door.answer('Runtime.callFunctionOn', { result: { type: 'object', value: PANEL_PROBE } });
  door.answer('Runtime.releaseObject', {});
};

/** Installs `Page.getLayoutMetrics` and the fixed-expression `Runtime.evaluate` of `/metrics`. */
export const installMetricsFixture = (door: FakeDebugger): void => {
  door.answer('Page.getLayoutMetrics', {
    cssLayoutViewport: { pageX: 0, pageY: 0, clientWidth: 1440, clientHeight: 860 },
    cssVisualViewport: {
      offsetX: 0,
      offsetY: 0,
      pageX: 0,
      pageY: 120,
      clientWidth: 1440,
      clientHeight: 860,
      scale: 1,
    },
    cssContentSize: { x: 0, y: 0, width: 1440, height: 2400 },
  });
  door.answer('Runtime.evaluate', {
    result: {
      type: 'object',
      value: {
        devicePixelRatio: 1,
        activeElement: 'html > body > div#app > input#prompt',
        route: { href: 'http://127.0.0.1:9301/#/kit', pathname: '/', hash: '#/kit' },
        focused: true,
      },
    },
  });
};

/** Installs the input and emulation commands (all answer `{}`) and `Page.captureScreenshot` (a 1170 x 2532 PNG). */
export const installInputFixture = (door: FakeDebugger): void => {
  for (const method of [
    'Input.dispatchMouseEvent',
    'Input.dispatchKeyEvent',
    'Input.dispatchTouchEvent',
    'Input.dispatchDragEvent',
    'Input.insertText',
    'Input.setInterceptDrags',
    'Emulation.setDeviceMetricsOverride',
    'Emulation.clearDeviceMetricsOverride',
    'Emulation.setTouchEmulationEnabled',
    'Page.removeScriptToEvaluateOnNewDocument',
    'Runtime.evaluate',
  ]) {
    door.answer(method, {});
  }
  door.answer('Page.addScriptToEvaluateOnNewDocument', { identifier: '7' });
  door.answer('Page.captureScreenshot', {
    data: Buffer.from(fakePng(1170, 2532)).toString('base64'),
  });
};
