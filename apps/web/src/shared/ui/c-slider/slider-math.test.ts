import { describe, expect, it } from 'vitest';

import {
  compactPart,
  dragValue,
  fillPercent,
  formatSliderValue,
  notchCrossesLabel,
  notchX,
  parseSliderInput,
  snapValue,
  stepValue,
  valueAt,
} from './slider-math.ts';

const RANGE = { min: 0, max: 100, step: 5 };

describe('slider math', () => {
  it('snaps to the step grid inside the range, coarse is ten times wider', () => {
    expect(snapValue(42, RANGE)).toBe(40);
    expect(snapValue(-10, RANGE)).toBe(0);
    expect(snapValue(250, RANGE)).toBe(100);
    expect(snapValue(42, RANGE, true)).toBe(50);
    expect(snapValue(0.3, { min: 0, max: 1, step: 0.05 })).toBe(0.3);
  });

  it('drags relatively: the start value moves by the dragged share of the track', () => {
    expect(dragValue({ start: 20, deltaX: 100, trackWidth: 200 }, RANGE)).toBe(70);
    expect(dragValue({ start: 20, deltaX: 0, trackWidth: 200 }, RANGE)).toBe(20);
    expect(dragValue({ start: 20, deltaX: -999, trackWidth: 200 }, RANGE)).toBe(0);
    expect(dragValue({ start: 20, deltaX: 10, trackWidth: 0 }, RANGE)).toBe(20);
  });

  it('gives the value under a point of the track, on the step grid and inside the range', () => {
    expect(valueAt(0.5, RANGE)).toBe(50);
    expect(valueAt(0.43, RANGE)).toBe(45);
    expect(valueAt(-1, RANGE)).toBe(0);
    expect(valueAt(2, RANGE)).toBe(100);
  });

  it('tells the room of an end icon from the track of a compact slider', () => {
    const box = { left: 0, right: 240, startIconRight: 28, endIconLeft: 212, reach: 8 };
    expect(compactPart(10, box)).toBe('start');
    expect(compactPart(36, box)).toBe('start');
    expect(compactPart(120, box)).toBe('track');
    expect(compactPart(204, box)).toBe('end');
    expect(compactPart(235, box)).toBe('end');
  });

  it('measures the fill', () => {
    expect(fillPercent(25, RANGE)).toBe(25);
    expect(fillPercent(500, RANGE)).toBe(100);
    expect(fillPercent(1, { min: 1, max: 1, step: 1 })).toBe(0);
  });

  it('places the notch where the fill edge would be: on the inset well, not the full track', () => {
    // a 200 px track with a 2 px inset: the well starts at x = 2 and is 196 px wide
    const at = (value: number): number => notchX(fillPercent(value, RANGE), 2, 196);
    expect(at(0)).toBe(2);
    expect(at(50)).toBe(100);
    expect(at(100)).toBe(198);
  });

  it('formats and parses values', () => {
    expect(formatSliderValue(0.35)).toBe('0,35');
    expect(formatSliderValue(30, '%')).toBe('30%');
    expect(formatSliderValue(0.1 + 0.2)).toBe('0,3');
    expect(parseSliderInput(' 12,5 ')).toBe(12.5);
    expect(parseSliderInput('abc')).toBeNull();
  });
});

describe('notchCrossesLabel', () => {
  it('is true inside the label and within its margin, false clear of it', () => {
    expect(notchCrossesLabel(50, 10, 90)).toBe(true);
    expect(notchCrossesLabel(10, 10, 90)).toBe(true);
    expect(notchCrossesLabel(94, 10, 90)).toBe(true);
    expect(notchCrossesLabel(95, 10, 90)).toBe(false);
    expect(notchCrossesLabel(5, 10, 90)).toBe(false);
  });
});

describe('stops', () => {
  const STOPS = { min: 50, max: 125, step: 1, stops: [50, 90, 100, 110, 125] };

  it('snaps to the nearest stop and steps from one stop to the next, the ends holding', () => {
    expect(snapValue(104, STOPS)).toBe(100);
    expect(snapValue(106, STOPS)).toBe(110);
    expect(stepValue(100, 1, STOPS)).toBe(110);
    expect(stepValue(100, -1, STOPS, 10)).toBe(50);
    expect(stepValue(125, 1, STOPS)).toBe(125);
    expect(stepValue(30, 1, { min: 0, max: 100, step: 5 }, 2)).toBe(40);
  });

  it('steps from a value between two stops to the stop on the side asked, skipping none', () => {
    expect(stepValue(95, 1, STOPS)).toBe(100);
    expect(stepValue(95, -1, STOPS)).toBe(90);
    expect(stepValue(95, 1, STOPS, 2)).toBe(110);
    expect(stepValue(95, -1, STOPS, 2)).toBe(50);
    expect(stepValue(40, 1, STOPS)).toBe(50);
    expect(stepValue(40, -1, STOPS)).toBe(50);
    expect(stepValue(130, -1, STOPS)).toBe(125);
  });

  it('spaces the stops evenly by index: the fill, a drag and a press all go by the stop, not by the value', () => {
    expect(STOPS.stops.map((stop) => fillPercent(stop, STOPS))).toEqual([0, 25, 50, 75, 100]);
    expect(fillPercent(95, STOPS)).toBe(37.5);
    // a quarter of the track is one stop, wherever it starts (50 -> 90 is 40 points, 110 -> 125 is 15)
    expect(dragValue({ start: 50, deltaX: 25, trackWidth: 100 }, STOPS)).toBe(90);
    expect(dragValue({ start: 110, deltaX: 25, trackWidth: 100 }, STOPS)).toBe(125);
    expect(dragValue({ start: 100, deltaX: -12, trackWidth: 100 }, STOPS)).toBe(100);
    expect(dragValue({ start: 100, deltaX: -13, trackWidth: 100 }, STOPS)).toBe(90);
    expect(dragValue({ start: 100, deltaX: -500, trackWidth: 100 }, STOPS)).toBe(50);
    expect(valueAt(0.5, STOPS)).toBe(100);
    expect(valueAt(0.8, STOPS)).toBe(110);
  });
});
