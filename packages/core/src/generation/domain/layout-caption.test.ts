import { describe, expect, it } from 'vitest';

import { layoutCaption } from './layout-caption.ts';

import type { LayoutBox } from '@onart/contracts';

/**
 * The goldens are the text of the Ming edit template's own caption chain, captured once with the engine's Python
 * (`engines/comfy/.venv/Scripts/python.exe`, no server and no GPU): `build_elements` of `comfy_extras/nodes_bounding_boxes.py`
 * (what `CreateBoundingBoxes` outputs), `BuildJsonPromptIdeogram.execute`, `ConvertDictionaryToString` and `ConvertArrayToString`
 * (indent 0), then the nodes of the template's «Ideogram JSON to Ming Caption» subgraph called in its order for each box
 * (`RegexExtract`, `RegexReplace`, `StringFormat`, `ComfyNumberConvert`, `ComfyMathExpression`, `CreateList`, `GetItemFromList`).
 */
const box = (
  fields: Partial<LayoutBox> & Pick<LayoutBox, 'x' | 'y' | 'w' | 'h' | 'words'>,
): LayoutBox => ({
  kind: 'object',
  ...fields,
});

const RELATION = 'Sits above the layers listed before it.';
const BASE = 'Base layer: fills the whole canvas, behind every other layer.';
const WHOLE = 'cx: 0.500, cy: 0.500, w: 1.000, h: 1.000';
const STYLE = '"ambient_lighting": "", "image_style": "; ; aesthetics: "}, "layers": [';

describe('layoutCaption', () => {
  it('gives the text the template builds for two boxes', () => {
    const caption = layoutCaption(
      'A retro radio poster',
      [
        box({
          x: 0.1,
          y: 0.05,
          w: 0.8,
          h: 0.1,
          kind: 'text',
          words: 'SUMMER SALE',
          colour: '#e4b23c',
        }),
        box({ x: 0.25, y: 0.3125, w: 0.5, h: 0.4, words: 'a vintage radio on a wooden table' }),
      ],
      { width: 896, height: 1152 },
    );
    expect(caption).toBe(
      [
        `{"canvas_settings": {"aspect_ratio": "7:9, 896 × 1152 px", ${STYLE}`,
        `  {"description": "A retro radio poster ", "coordinates": "${WHOLE}", "hierarchy_and_relation": "${BASE}", "color_specs": ["#E4B23C"]},`,
        `  {"description": "Text layer reading \\"SUMMER SALE\\". ", "coordinates": "cx: 0.500, cy: 0.100, w: 0.800, h: 0.100", "hierarchy_and_relation": "${RELATION}", "color_specs": ["#E4B23C"]},`,
        `  {"description": "a vintage radio on a wooden table", "coordinates": "cx: 0.500, cy: 0.512, w: 0.500, h: 0.400", "hierarchy_and_relation": "${RELATION}", "color_specs": []}`,
        ']}',
      ].join('\n'),
    );
  });

  it('rounds a half to the even neighbour on the grid and in a centre, as the engine does', () => {
    const caption = layoutCaption(
      'A banner',
      [box({ x: 0.062, y: 0.0625, w: 0.001, h: 0.2, kind: 'text', words: 'OK' })],
      { width: 1024, height: 1024 },
    );
    expect(caption).toBe(
      [
        `{"canvas_settings": {"aspect_ratio": "1:1, 1024 × 1024 px", ${STYLE}`,
        `  {"description": "A banner ", "coordinates": "${WHOLE}", "hierarchy_and_relation": "${BASE}", "color_specs": []},`,
        `  {"description": "Text layer reading \\"OK\\". ", "coordinates": "cx: 0.062, cy: 0.162, w: 0.001, h: 0.200", "hierarchy_and_relation": "${RELATION}", "color_specs": []}`,
        ']}',
      ].join('\n'),
    );
  });

  it('reduces the canvas ratio and lays a box over the whole frame', () => {
    const caption = layoutCaption(
      'Fox',
      [box({ x: 0, y: 0, w: 1, h: 1, words: 'a fox in the snow' })],
      {
        width: 1000,
        height: 600,
      },
    );
    expect(caption).toContain('"aspect_ratio": "5:3, 1000 × 600 px"');
    expect(caption).toContain(
      `{"description": "a fox in the snow", "coordinates": "${WHOLE}", "hierarchy_and_relation": "${RELATION}", "color_specs": []}`,
    );
  });

  it('stays valid JSON when the words hold quotes, backslashes and line breaks', () => {
    const caption = layoutCaption(
      'A "quoted"\nprompt \\ here',
      [box({ x: 0.1, y: 0.1, w: 0.2, h: 0.2, kind: 'text', words: 'say "hi"\nnow' })],
      { width: 512, height: 512 },
    );
    const parsed = JSON.parse(caption) as { layers: { description: string }[] };
    expect(parsed.layers.map((layer) => layer.description)).toEqual([
      'A "quoted"\nprompt \\ here ',
      'Text layer reading "say "hi"\nnow". ',
    ]);
  });
});
