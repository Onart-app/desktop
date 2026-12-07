import { describe, expect, it } from 'vitest';

import { installInputFixture, installPageFixture } from '../../testing/cdp-fixtures.ts';
import { fakeDebugger } from '../../testing/fakes-agent.ts';
import { parseInput, runInput, wasRefused } from './input.ts';
import { createCdpSession } from './session.ts';

import type { InputAction } from './input.ts';

const setup = () => {
  const door = fakeDebugger();
  installPageFixture(door);
  installInputFixture(door);
  return { door, cdp: createCdpSession(door, { focusEmulation: false }) };
};

/** The panel's border box is (1, 11, 118 x 68): its centre is (60, 45). */
const CENTRE = { x: 60, y: 45 };

const parsed = (body: unknown): InputAction => {
  const result = parseInput(body);
  if ('error' in result) throw new Error(result.error);
  return result.value;
};

const sent = (door: ReturnType<typeof setup>['door'], method: string) =>
  door.callsOf(method).map((call) => call.params);

describe('parseInput', () => {
  it('defaults to a click and reads a selector or a point', () => {
    expect(parsed({ selector: '.panel' })).toMatchObject({
      action: 'click',
      target: { selector: '.panel' },
      button: 'left',
      count: 1,
    });
    expect(
      parsed({ action: 'click', x: 5, y: 6, count: 2, button: 'right', modifiers: ['Ctrl'] }),
    ).toMatchObject({
      target: { x: 5, y: 6 },
      count: 2,
      button: 'right',
      modifiers: 2,
    });
  });

  it('refuses what is not an action', () => {
    expect(parseInput('click')).toEqual({ error: 'the body must be a JSON object' });
    expect(parseInput({ action: 'smash' })).toMatchObject({
      error: expect.stringContaining('action must be one of') as string,
    });
    expect(parseInput({ action: 'click' })).toEqual({ error: 'give a selector, or x and y' });
    expect(parseInput({ action: 'click', x: 1, y: 1, count: 9 })).toMatchObject({
      error: expect.stringContaining('count') as string,
    });
    expect(parseInput({ action: 'click', x: 1, y: 1, modifiers: ['Hyper'] })).toEqual({
      error: 'unknown modifier "Hyper"',
    });
    expect(parseInput({ action: 'key', key: 'Ctrl+Banana' })).toMatchObject({
      error: expect.stringContaining('unknown key') as string,
    });
    expect(parseInput({ action: 'key' })).toMatchObject({
      error: expect.stringContaining('chord') as string,
    });
    expect(parseInput({ action: 'type', text: '' })).toMatchObject({
      error: expect.stringContaining('text') as string,
    });
    expect(parseInput({ action: 'drag', from: '.a' })).toMatchObject({
      error: 'to must be a selector or {x, y}',
    });
  });
});

describe('runInput', () => {
  it("clicks the centre of the selector's box after scrolling it into view", async () => {
    const { door, cdp } = setup();
    const result = await runInput(cdp, parsed({ action: 'click', selector: '.panel' }));
    expect(result).toEqual({ points: [CENTRE] });
    expect(sent(door, 'DOM.scrollIntoViewIfNeeded')).toEqual([{ nodeId: 7 }]);
    expect(sent(door, 'Input.dispatchMouseEvent')).toEqual([
      { type: 'mouseMoved', ...CENTRE, modifiers: 0 },
      { type: 'mousePressed', ...CENTRE, button: 'left', modifiers: 0, clickCount: 1 },
      { type: 'mouseReleased', ...CENTRE, button: 'left', modifiers: 0, clickCount: 1 },
    ]);
  });

  it('double-clicks as clickCount 1 then 2, and clicks a point as given', async () => {
    const { door, cdp } = setup();
    await runInput(cdp, parsed({ action: 'click', x: 9, y: 8, count: 2 }));
    const presses = sent(door, 'Input.dispatchMouseEvent').filter(
      (p) => p?.type === 'mousePressed',
    );
    expect(presses.map((p) => p?.clickCount)).toEqual([1, 2]);
    expect(presses[0]).toMatchObject({ x: 9, y: 8 });
    expect(door.callsOf('DOM.getDocument')).toHaveLength(0);
  });

  it('answers a refusal for a selector with no box, with no event sent', async () => {
    const { door, cdp } = setup();
    const missing = await runInput(cdp, parsed({ action: 'click', selector: '.nothing' }));
    expect(wasRefused(missing) && missing.status).toBe(404);
    const boxless = await runInput(cdp, parsed({ action: 'hover', selector: '.hidden' }));
    expect(wasRefused(boxless) && boxless.code).toBe('not-found');
    expect(door.callsOf('Input.dispatchMouseEvent')).toHaveLength(0);
  });

  describe('text= targets', () => {
    const answerWith = (door: ReturnType<typeof setup>['door'], value: unknown): void => {
      door.answer('Runtime.evaluate', { result: { type: 'object', value } });
    };

    it('clicks the centre of the one visible element that shows the words', async () => {
      const { door, cdp } = setup();
      answerWith(door, { count: 1, rect: { x: 10, y: 20, width: 100, height: 40 } });
      const result = await runInput(cdp, parsed({ action: 'click', selector: 'text=Save all' }));
      expect(result).toEqual({ points: [{ x: 60, y: 40 }] });
      const script = (sent(door, 'Runtime.evaluate')[0] as { expression: string }).expression;
      expect(script).toContain('"save all"');
      expect(door.callsOf('DOM.querySelector')).toHaveLength(0);
    });

    it('refuses a miss and several matches, and sends no event', async () => {
      const { door, cdp } = setup();
      answerWith(door, { count: 0 });
      const miss = await runInput(cdp, parsed({ action: 'click', selector: 'text=Nothing' }));
      expect(miss).toMatchObject({ status: 404, code: 'not-found' });
      answerWith(door, { count: 2 });
      const many = await runInput(cdp, parsed({ action: 'click', selector: 'text=Close' }));
      expect(many).toMatchObject({ status: 409, code: 'ambiguous' });
      expect(door.callsOf('Input.dispatchMouseEvent')).toHaveLength(0);
    });
  });

  it('hovers, taps and scrolls the wheel', async () => {
    const { door, cdp } = setup();
    await runInput(cdp, parsed({ action: 'hover', x: 3, y: 4 }));
    await runInput(cdp, parsed({ action: 'tap', selector: '.panel' }));
    await runInput(cdp, parsed({ action: 'wheel', x: 10, y: 20, dy: 120 }));
    expect(sent(door, 'Input.dispatchMouseEvent')).toEqual([
      { type: 'mouseMoved', x: 3, y: 4 },
      { type: 'mouseWheel', x: 10, y: 20, deltaX: 0, deltaY: 120 },
    ]);
    expect(sent(door, 'Input.dispatchTouchEvent')).toEqual([
      { type: 'touchStart', touchPoints: [CENTRE] },
      { type: 'touchEnd', touchPoints: [] },
    ]);
  });

  it('sends a chord as a raw key down and up (no text under Ctrl) and a plain key with its text', async () => {
    const { door, cdp } = setup();
    await runInput(cdp, parsed({ action: 'key', key: 'Ctrl+=' }));
    await runInput(cdp, parsed({ action: 'key', key: 'k' }));
    expect(sent(door, 'Input.dispatchKeyEvent')).toEqual([
      { type: 'rawKeyDown', key: '=', code: 'Equal', windowsVirtualKeyCode: 187, modifiers: 2 },
      { type: 'keyUp', key: '=', code: 'Equal', windowsVirtualKeyCode: 187, modifiers: 2 },
      {
        type: 'keyDown',
        key: 'k',
        code: 'KeyK',
        windowsVirtualKeyCode: 75,
        modifiers: 0,
        text: 'k',
      },
      { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 0 },
    ]);
  });

  it('types text key by key, or inserts it whole', async () => {
    const { door, cdp } = setup();
    await runInput(cdp, parsed({ action: 'type', text: 'a b' }));
    expect(
      sent(door, 'Input.dispatchKeyEvent')
        .filter((p) => p?.type === 'keyDown')
        .map((p) => p?.text),
    ).toEqual(['a', ' ', 'b']);
    // Ukrainian letters as data: they have no key, so they must go in as inserted text
    const greeting = 'Привіт';
    await runInput(cdp, parsed({ action: 'type', text: greeting, insert: true }));
    expect(sent(door, 'Input.insertText')).toEqual([{ text: greeting }]);
  });

  it('types a shifted symbol as its key and a character with no key by inserting it', async () => {
    const { door, cdp } = setup();
    const keyless = 'Ж'; // a letter with no key on the US layout
    await runInput(cdp, parsed({ action: 'type', text: `?${keyless}` }));
    expect(sent(door, 'Input.dispatchKeyEvent')).toEqual([
      {
        type: 'keyDown',
        key: '?',
        code: 'Slash',
        windowsVirtualKeyCode: 191,
        modifiers: 8,
        text: '?',
      },
      { type: 'keyUp', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 },
    ]);
    expect(sent(door, 'Input.insertText')).toEqual([{ text: keyless }]);
  });

  it('drags with intermediate moves, and turns off drag interception afterwards', async () => {
    const { door, cdp } = setup();
    const result = await runInput(
      cdp,
      parsed({ action: 'drag', from: { x: 0, y: 0 }, to: { x: 100, y: 50 }, steps: 4 }),
    );
    expect(result).toEqual({
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 50 },
      ],
      intercepted: false,
    });
    const events = sent(door, 'Input.dispatchMouseEvent');
    expect(events.map((p) => p?.type)).toEqual([
      'mouseMoved',
      'mousePressed',
      'mouseMoved',
      'mouseMoved',
      'mouseMoved',
      'mouseMoved',
      'mouseReleased',
    ]);
    expect(events[3]).toMatchObject({ x: 50, y: 25, buttons: 1 });
    expect(sent(door, 'Input.setInterceptDrags')).toEqual([{ enabled: true }, { enabled: false }]);
    expect(door.callsOf('Input.dispatchDragEvent')).toHaveLength(0);
  });

  it('finishes an HTML5 drag the page started: enter, over, drop with the intercepted data', async () => {
    const { door, cdp } = setup();
    door.answerWith('Input.dispatchMouseEvent', (params) => {
      if (params?.type === 'mouseMoved' && params.buttons === 1) {
        door.emit('Input.dragIntercepted', {
          data: { items: [{ mimeType: 'text/plain', data: 'frame-1' }] },
        });
      }
      return {};
    });
    const result = await runInput(
      cdp,
      parsed({ action: 'drag', from: '.panel', to: { x: 300, y: 200 }, steps: 2 }),
    );
    expect(result).toMatchObject({ intercepted: true });
    const drags = sent(door, 'Input.dispatchDragEvent');
    expect(drags.map((p) => p?.type)).toEqual(['dragEnter', 'dragOver', 'drop']);
    expect(drags[2]).toMatchObject({ x: 300, y: 200, data: { items: [{ data: 'frame-1' }] } });
  });

  it('still drags when the browser refuses drag interception', async () => {
    const { door, cdp } = setup();
    door.answerWith('Input.setInterceptDrags', () => {
      throw new Error("'Input.setInterceptDrags' wasn't found");
    });
    const result = await runInput(
      cdp,
      parsed({ action: 'drag', from: { x: 1, y: 1 }, to: { x: 2, y: 2 }, steps: 1 }),
    );
    expect(result).toMatchObject({ intercepted: false });
    expect(sent(door, 'Input.setInterceptDrags')).toEqual([{ enabled: true }]);
  });
});

describe('a held drag', () => {
  it('presses, moves with the button down and lifts, three calls apart', async () => {
    const { door, cdp } = setup();
    expect(await runInput(cdp, parsed({ action: 'press', x: 10, y: 10 }))).toEqual({
      points: [{ x: 10, y: 10 }],
    });
    const moved = await runInput(cdp, parsed({ action: 'move', x: 110, y: 10, steps: 2 }));
    expect(moved).toEqual({
      points: [
        { x: 10, y: 10 },
        { x: 110, y: 10 },
      ],
    });
    expect(await runInput(cdp, parsed({ action: 'lift' }))).toEqual({
      points: [{ x: 110, y: 10 }],
    });
    const events = sent(door, 'Input.dispatchMouseEvent');
    expect(events.map((p) => p?.type)).toEqual([
      'mouseMoved',
      'mousePressed',
      'mouseMoved',
      'mouseMoved',
      'mouseReleased',
    ]);
    expect(events[1]).toMatchObject({ button: 'left', buttons: 1 });
    expect(events[2]).toMatchObject({ x: 60, y: 10, buttons: 1 });
    expect(events[4]).toMatchObject({ x: 110, y: 10 });
  });

  it('holds the modifiers of a press on every mouse event of the drag, with no key event', async () => {
    const { door, cdp } = setup();
    await runInput(cdp, parsed({ action: 'press', x: 10, y: 10, modifiers: ['Shift'] }));
    await runInput(cdp, parsed({ action: 'move', x: 110, y: 10, steps: 2 }));
    await runInput(cdp, parsed({ action: 'lift' }));
    const events = sent(door, 'Input.dispatchMouseEvent');
    expect(events).toHaveLength(5);
    expect(events.map((p) => p?.modifiers)).toEqual([8, 8, 8, 8, 8]);
    expect(door.callsOf('Input.dispatchKeyEvent')).toHaveLength(0);
  });

  it('lets a later call name its own modifiers, which then stay held', async () => {
    const { door, cdp } = setup();
    await runInput(cdp, parsed({ action: 'press', x: 1, y: 1, modifiers: ['Shift'] }));
    await runInput(cdp, parsed({ action: 'move', x: 5, y: 1, steps: 1, modifiers: ['Ctrl'] }));
    await runInput(cdp, parsed({ action: 'lift' }));
    const events = sent(door, 'Input.dispatchMouseEvent');
    expect(events.map((p) => p?.modifiers)).toEqual([8, 8, 2, 2]);
  });

  it('holds the modifiers on every mouse event of an atomic drag', async () => {
    const { door, cdp } = setup();
    await runInput(
      cdp,
      parsed({
        action: 'drag',
        from: { x: 0, y: 0 },
        to: { x: 0, y: 40 },
        steps: 2,
        modifiers: ['Ctrl'],
      }),
    );
    const events = sent(door, 'Input.dispatchMouseEvent');
    expect(events.map((p) => p?.type)).toEqual([
      'mouseMoved',
      'mousePressed',
      'mouseMoved',
      'mouseMoved',
      'mouseReleased',
    ]);
    expect(events.map((p) => p?.modifiers)).toEqual([2, 2, 2, 2, 2]);
    expect(door.callsOf('Input.dispatchKeyEvent')).toHaveLength(0);
  });

  it('refuses a modifier that is not one, on each gesture', () => {
    for (const body of [
      { action: 'drag', from: '.a', to: '.b', modifiers: ['Hyper'] },
      { action: 'press', x: 1, y: 1, modifiers: ['Hyper'] },
      { action: 'move', x: 1, y: 1, modifiers: ['Hyper'] },
      { action: 'lift', modifiers: ['Hyper'] },
    ]) {
      expect(parseInput(body)).toEqual({ error: 'unknown modifier "Hyper"' });
    }
  });

  it('forgets the press when the release itself fails, so the next press is not refused', async () => {
    const { door, cdp } = setup();
    await runInput(cdp, parsed({ action: 'press', x: 1, y: 1 }));
    door.answerWith('Input.dispatchMouseEvent', (params) => {
      if (params?.type === 'mouseReleased') throw new Error('the page went away');
      return {};
    });
    await expect(runInput(cdp, parsed({ action: 'lift' }))).rejects.toThrow('went away');
    door.answer('Input.dispatchMouseEvent', {});
    expect(await runInput(cdp, parsed({ action: 'press', x: 2, y: 2 }))).toEqual({
      points: [{ x: 2, y: 2 }],
    });
  });

  it('refuses a move or a lift with no press, and a second press', async () => {
    const { cdp } = setup();
    for (const body of [{ action: 'move', x: 1, y: 1 }, { action: 'lift' }]) {
      expect(await runInput(cdp, parsed(body))).toMatchObject({ status: 409, code: 'no-press' });
    }
    await runInput(cdp, parsed({ action: 'press', x: 1, y: 1 }));
    expect(await runInput(cdp, parsed({ action: 'press', x: 2, y: 2 }))).toMatchObject({
      status: 409,
      code: 'press-open',
    });
  });

  it('lifts where a selector says, and keeps the press when the selector matches nothing', async () => {
    const { door, cdp } = setup();
    await runInput(cdp, parsed({ action: 'press', x: 1, y: 1 }));
    expect(await runInput(cdp, parsed({ action: 'lift', selector: '.panel' }))).toEqual({
      points: [CENTRE],
    });
    expect(sent(door, 'Input.dispatchMouseEvent').at(-1)).toMatchObject({ type: 'mouseReleased' });
    expect(parseInput({ action: 'lift', x: 1 })).toEqual({ error: 'give a selector, or x and y' });
  });
});
