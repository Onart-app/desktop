import { freeName } from '@onart/contracts';

import { f, w } from '../../shared/i18n/index.ts';
import { workspaceName } from '../../shared/lib/index.ts';

import type {
  Project,
  ProjectId,
  WorkspaceContents,
  WorkspaceDeleteFate,
  WorkspaceId,
} from '@onart/contracts';

const words = () => w().web.entities.workspace.delete;

/** What the user chose in the delete dialog: what becomes of the workspace's content and, for a move, where, how and with the trash or not. */
export interface DeleteChoice {
  /** `purge` (the default, the user's) deletes everything for good; `move` takes it into another workspace. */
  mode: 'purge' | 'move';
  /** The workspace a move goes into; null while none is picked. */
  into: WorkspaceId | null;
  /** A move keeps the projects as they are, or gathers every frame in one project named after the workspace. */
  keep: 'projects' | 'one';
  /** A move takes the trashed frames into the target's trash (on by default: nothing is lost unless the user says so), or they go for good. */
  trash: boolean;
}

/** The choice the dialog opens on: «Видалити назавжди», and for a move the projects as they are with their trash. */
export const DEFAULT_DELETE_CHOICE: DeleteChoice = {
  mode: 'purge',
  into: null,
  keep: 'projects',
  trash: true,
};

/** The project a failed delete into one project made, with the workspace it lives in: only that workspace's retry may fill it (`fate.project`). */
export interface DeleteRetry {
  project: ProjectId;
  into: WorkspaceId;
}

/**
 * The fate `workspaces.delete` is called with for `choice`, or null while a move has no target. A delete into one project that
 * failed midway (`retry`, the same target) names the project it made, so the second call fills it instead of making another.
 */
export function deleteFate(
  choice: DeleteChoice,
  retry: DeleteRetry | null,
): WorkspaceDeleteFate | null {
  if (choice.mode === 'purge') {
    return { kind: 'purge' };
  }
  if (choice.into === null) {
    return null;
  }
  const move = { kind: 'move', into: choice.into, keep: choice.keep, trash: choice.trash } as const;
  return choice.keep === 'one' && retry?.into === choice.into
    ? { ...move, project: retry.project }
    : move;
}

/**
 * A workspace that holds nothing a delete would take (no frame, trashed frame, reference, saved text, «добірка» or board note; the empty
 * «Колекція» every workspace keeps is no content): nothing to choose, the dialog only asks.
 */
export function isEmptyWorkspace(
  contents: Pick<
    WorkspaceContents,
    'frames' | 'trashed' | 'refs' | 'texts' | 'selections' | 'notes'
  >,
): boolean {
  return (
    contents.frames === 0 &&
    contents.trashed === 0 &&
    contents.refs === 0 &&
    contents.texts === 0 &&
    contents.selections === 0 &&
    contents.notes === 0
  );
}

/** The danger button's verb: a purge deletes for good, a move moves and then deletes. */
export function deleteConfirmLabel(choice: DeleteChoice): string {
  return choice.mode === 'purge' ? words().purge : words().move;
}

/**
 * The name of the project a delete into one project fills: the one an earlier, failed call made, else the first name free studio-wide
 * after the workspace's (the studio makes it the same way).
 */
export function gatheringName(
  workspaceName: string,
  projects: readonly Pick<Project, 'id' | 'name'>[],
  retry: DeleteRetry | null,
): string {
  const made = retry === null ? undefined : projects.find((one) => one.id === retry.project);
  return (
    made?.name ??
    freeName(
      projects.map((one) => one.name),
      workspaceName,
    )
  );
}

/** What the sentence under the choices is made from. */
export interface DeleteSentenceInput {
  /** What the workspace holds now (`workspaces.contents`). */
  contents: WorkspaceContents;
  choice: DeleteChoice;
  /** The name of the workspace a move goes into; null for a purge. */
  intoName: string | null;
  /** The name of the project a delete into one project fills (`gatheringName`). */
  gatherName: string;
}

/** An exact count («1 240 кадрів», as the move's counts say it; the hubs' `counted` rounds past a thousand). */
const counted = (count: number, word: (n: number) => string): string =>
  `${f().digits(count)} ${word(count)}`;

/** What becomes of a part of the content: it goes to the target, or it is deleted for good. */
type Fate = 'moved' | 'deleted';

/** The main clause (projects or frames) with its fate, which the trash's «— теж» points back to. */
interface Lead {
  text: string;
  fate: Fate;
}

/** The sentence's pieces: the main clause, the sentences that follow it. */
interface Clauses {
  lead: Lead | null;
  more: string[];
}

/** «a, b і c» for the parts that are there, nothing for none. */
function listed(parts: readonly string[]): string {
  return parts.length < 2 ? (parts[0] ?? '') : f().list(parts);
}

/**
 * The board notes a delete ends: a purge all of them; a move keeps those in its moved projects' sections (`keep: 'projects'`) and those
 * in the sections of its projects in the trash when the trash moves.
 */
function endedNotes(
  { notes, projectNotes, trashNotes }: WorkspaceContents,
  choice: DeleteChoice,
): number {
  if (choice.mode === 'purge') {
    return notes;
  }
  return notes - (choice.keep === 'projects' ? projectNotes : 0) - (choice.trash ? trashNotes : 0);
}

/** The «добірки» and the board notes the delete ends with the workspace (`endedNotes`). */
function endedClause(contents: WorkspaceContents, choice: DeleteChoice): string[] {
  const { selections } = contents;
  const notes = endedNotes(contents, choice);
  const parts = [
    ...(selections === 0 ? [] : [counted(selections, w().web.shared.lib.plural.selection)]),
    ...(notes <= 0 ? [] : [counted(notes, w().web.shared.lib.plural.boardNote)]),
  ];
  return parts.length === 0 ? [] : [words().sentence.deleted(listed(parts))];
}

function purgeClauses({ contents, choice }: DeleteSentenceInput): Clauses {
  const { projects, frames, refs, texts, outside } = contents;
  const projectsPart = counted(projects, w().web.shared.lib.plural.collectionAccusative);
  const text =
    frames === 0
      ? projectsPart
      : words().sentence.framesOfProjects(
          counted(frames, w().web.shared.lib.plural.frame),
          counted(projects, w().web.shared.lib.plural.collectionGenitive),
        );
  const folders = outside
    .map((one) => `«${workspaceName(one)}» (${one.outputRoot.win})`)
    .join(', ');
  return {
    lead: projects === 0 ? null : { text: words().sentence.deletedForever(text), fate: 'deleted' },
    more: [
      ...(refs === 0
        ? []
        : [words().sentence.deletedForever(counted(refs, w().web.shared.lib.plural.reference))]),
      ...(texts === 0
        ? []
        : [words().sentence.deletedForever(counted(texts, w().web.shared.lib.plural.savedText))]),
      ...endedClause(contents, choice),
      ...(outside.length === 0 ? [] : [words().sentence.outsideFolders(folders)]),
    ],
  };
}

/** The leading sentence of a delete into one project: the frames (or, with none, the references) that move into it; with neither, the emptied projects simply go. */
function gatherLead({ contents, gatherName }: DeleteSentenceInput, to: string): Lead | null {
  const { projects, frames, refs, texts } = contents;
  const place = words().sentence.newCollection(gatherName, to);
  const movedInto = (what: string): Lead => ({
    text: words().sentence.movedInto(what, place),
    fate: 'moved',
  });
  if (frames > 0) {
    return movedInto(counted(frames, w().web.shared.lib.plural.frame));
  }
  if (refs > 0) {
    return movedInto(counted(refs, w().web.shared.lib.plural.reference));
  }
  if (texts > 0) {
    return movedInto(counted(texts, w().web.shared.lib.plural.savedText));
  }
  return projects === 0
    ? null
    : {
        text: words().sentence.deletedNoFrames(
          counted(projects, w().web.shared.lib.plural.collectionAccusative),
        ),
        fate: 'deleted',
      };
}

/** The references of a delete into one project: a file whose hash the project already holds goes, and `contents` cannot tell which. */
function gatherMore({ frames, refs, texts }: WorkspaceContents): string[] {
  const duplicates =
    frames > 0 && refs > 0
      ? [words().sentence.refsDuplicates(refs)]
      : refs > 1
        ? [words().sentence.duplicatesGo]
        : [];
  // the texts follow the frames and references into the new collection (a text the target holds already is the same one)
  return [
    ...duplicates,
    ...(texts > 0 && (frames > 0 || refs > 0)
      ? [words().sentence.moved(counted(texts, w().web.shared.lib.plural.savedText))]
      : []),
  ];
}

function moveClauses(input: DeleteSentenceInput, to: string): Clauses {
  const { contents, choice } = input;
  if (choice.keep === 'one') {
    return {
      lead: gatherLead(input, to),
      more: [...gatherMore(contents), ...endedClause(contents, choice)],
    };
  }
  return {
    lead:
      contents.projects === 0
        ? null
        : {
            text: words().sentence.movedTo(
              counted(contents.projects, w().web.shared.lib.plural.collectionAccusative),
              to,
            ),
            fate: 'moved',
          },
    more: endedClause(contents, choice),
  };
}

/** The trash's part: «— теж» after a lead with the same fate, else its own verb; null when the trash holds nothing. */
function trashClause(
  trashed: number,
  lead: Lead | null,
  trashFate: Fate,
  to: string,
): string | null {
  if (trashed === 0) {
    return null;
  }
  const frames = words().sentence.fromTrash(counted(trashed, w().web.shared.lib.plural.frame));
  if (lead?.fate === trashFate) {
    return words().sentence.trashToo(frames);
  }
  return trashFate === 'moved'
    ? words().sentence.movedTo(frames, to)
    : words().sentence.deletedForever(frames);
}

/**
 * The one sentence under the dialog's choices, from what the workspace holds and what the user chose: «12 кадрів із 3 проєктів
 * буде видалено назавжди, 4 кадри із кошика — теж.», «3 проєкти буде перенесено в «Робота», 4 кадри із кошика — теж.», «12 кадрів буде
 * перенесено в нову колекцію «Дім» у «Робота».». Its verbs are impersonal so they agree with any number; a part that is zero is left out;
 * a workspace that holds nothing is «Простір порожній.».
 */
export function deleteSentence(input: DeleteSentenceInput): string {
  const { contents, choice, intoName } = input;
  if (isEmptyWorkspace(contents)) {
    return words().sentence.empty;
  }
  const to = `«${intoName ?? ''}»`;
  const { lead, more } = choice.mode === 'purge' ? purgeClauses(input) : moveClauses(input, to);
  const trashFate: Fate = choice.mode === 'move' && choice.trash ? 'moved' : 'deleted';
  const first = [lead?.text ?? null, trashClause(contents.trashed, lead, trashFate, to)]
    .filter((part) => part !== null)
    .join(', ');
  return [first, ...more]
    .filter((part) => part !== '')
    .map((part) => `${part}.`)
    .join(' ');
}
