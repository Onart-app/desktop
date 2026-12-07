/**
 * What the words guard's refusals share: a finding, and the TypeScript pieces of a source file (a `.ts` file is one piece, a `.vue`
 * file has its script blocks) with the line each stands on.
 */
import { parse } from 'vue/compiler-sfc';
import ts from 'typescript';

/** One finding: the file (repo-relative), its line and what stands there. */
export interface Offence {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

/** A TypeScript or JavaScript piece of a file, with the line its first character stands on (0-based offset of lines). */
export interface Piece {
  readonly source: string;
  readonly lineOffset: number;
}

/** The scripts of a `.vue` file (a `.ts` file is one piece); the template is read by the guard's own template walk. */
export function scriptsOf(file: string, source: string): Piece[] {
  if (!file.endsWith('.vue')) {
    return [{ source, lineOffset: 0 }];
  }
  const { descriptor } = parse(source, { filename: file });
  return [descriptor.script, descriptor.scriptSetup].flatMap((block) =>
    block === null ? [] : [{ source: block.content, lineOffset: block.loc.start.line - 1 }],
  );
}

/** The parsed piece, with parent links. */
export const sourceOf = (piece: Piece): ts.SourceFile =>
  ts.createSourceFile('piece.ts', piece.source, ts.ScriptTarget.Latest, true);

/** The 1-based line of a node in the file (a script block's offset included). */
export const lineOf = (node: ts.Node, sf: ts.SourceFile, piece: Piece): number =>
  sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 + piece.lineOffset;
