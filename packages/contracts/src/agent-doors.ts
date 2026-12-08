/**
 * The agents' doors: every procedure of the studio API that an agent may call has its own door (an `onart` command or an MCP tool that
 * calls it), or is listed here as reachable through the generic door alone (`onart api`, the MCP tools `api_read` and `api_change`),
 * with the reason no door of its own carries it. A procedure that is neither fails the door test in `apps/cli`, and so does a row
 * whose procedure has gained a door of its own: a new procedure either gets its command (skill `add-rig-command`) or a row here.
 * The user's own procedures (`USER_ONLY_PROCEDURES`) are not agents' doors and are not listed.
 */

/** Opens a folder in the file manager of the PC: a window control, an agent reads the path from the listing. */
const OPEN_FOLDER =
  'opens a folder in the PC’s file manager, a control of the window; an agent reads the path from the listing and works with the files';

/** The undo of a delete the window offers in its toast. */
const UNDO_DELETE =
  'the undo the window offers in the toast of a delete; an agent that deletes knows what it deleted';

/** The choices that fill a filter of the window's catalog page. */
const FACETS = 'the choices of a filter of the window’s catalog page';

/** A catalog download that runs: the window's cancel button. */
const CANCEL_DOWNLOAD = 'the cancel button of a download that runs in the window’s list';

/** A row of a model folder the window deletes with a question. */
const DELETE_FILE =
  'the delete of a file from the window’s model page, asked there with a question';

/**
 * The procedures that only the generic door carries, each with the reason. A row is the question «why has no command or tool of its own
 * been written»: a window control, a probe, or a rare act that `onart api <procedure>` says well enough.
 */
export const GENERIC_DOOR_PROCEDURES: Readonly<Record<string, string>> = {
  'system.health':
    'the liveness probe of the launcher and the shell; an agent reads `onart status`',
  'system.shutdown':
    'the window’s and the launcher’s quit; an agent never stops the studio of the user',
  'system.load':
    'the studio’s load figures for the window’s status line; `onart status` says what an agent needs',
  'environment.cancel': 'the cancel button of the engine install in the window’s settings',
  'gallery.status': 'where the gallery folder stands, for the window’s settings page',
  'gallery.move':
    'moves the user’s whole gallery folder: the user’s act, which needs the word of the user; `onart api` carries it with `--yes`',
  'gallery.room': 'the free room for a gallery move, asked by the window’s dialog before it',
  'transfer.previewSettings': 'the confirm of a settings import, asked by the window before it',
  'transfer.previewGallery': 'the choice of a gallery import, asked by the window before it',
  'transfer.galleryContents': 'the choice of a gallery export, asked by the window before it',
  'transfer.cancel': 'the stop button of a gallery export or import in the window’s disk page',
  'report.preview':
    'the list the window’s support report row shows before it writes; an agent runs `onart report`, which prints the same list',
  'report.export':
    'the window’s support report row; an agent runs `onart report`, which writes the same file with the studio up or closed',
  'report.status':
    'the line under the window’s support report row; `onart report` answers when its file is written',
  'folders.cancel':
    'the cancel button of the move of the models or engine folder in the window’s settings',
  'folders.room':
    'the weight and the free room for a folder move, asked by the window’s dialog before it',
  'turns.list':
    'the window’s feed of turns; an agent follows a turn with `onart wait` and reads frames with `onart frames`',
  'assets.upload':
    'the window’s upload of a picture the user drops in; an agent imports files with `onart import`',
  'frames.reveal': 'shows a frame in the file manager of the PC, a control of the window',
  'loras.openFolder': OPEN_FOLDER,
  'loras.setTriggerWords':
    'the field of the window’s LoRA page; an agent writes the words of a prompt itself',
  'loras.hubFacets': FACETS,
  'loras.cancelDownload': CANCEL_DOWNLOAD,
  'loras.undoDelete': UNDO_DELETE,
  'models.catalogFacets': FACETS,
  'models.dismissFailed': 'the × on a failed download of the window’s list',
  'models.deleteLeftover':
    'the clean-up button of the window’s model page for the bytes a download left',
  'models.deleteFile': DELETE_FILE,
  'models.openFolder': OPEN_FOLDER,
  'models.revealFile': 'shows a model file in the file manager of the PC, a control of the window',
  'models.undoDelete': UNDO_DELETE,
  'draft.get': 'the window’s unsent draft of the prompt panel: state of the window, never of a job',
  'draft.set': 'the window’s unsent draft of the prompt panel: state of the window, never of a job',
  'llm.models': 'the list the window’s assistant page picks from; an agent reads `onart models`',
  'llm.cancel': 'the stop button of the window’s assistant reply',
  'llm.hubFacets': FACETS,
  'llm.cancelDownload': CANCEL_DOWNLOAD,
  'llm.openFolder': OPEN_FOLDER,
  'llm.deleteFile': DELETE_FILE,
  'llm.undoDelete': UNDO_DELETE,
  'helpers.facets': FACETS,
  'helpers.openFolder': OPEN_FOLDER,
  'helpers.delete': DELETE_FILE,
  'helpers.undoDelete': UNDO_DELETE,
  'memory.cancel':
    'the cancel button of a memory act in the window’s list; an agent frees memory with `onart free`',
  'settings.folders':
    'the folders the window’s settings page draws as rows; an agent reads `onart settings`',
  'settings.testLlm': 'the «test the assistant» button of the window’s settings',
  'cloud.check':
    'the «check» button of a cloud connection, which sends the user’s key to his own service; agents never connect, they use the models it brings (`onart models`)',
  'settings.openFolder': OPEN_FOLDER,
  'agent.calls':
    'the log of the agents’ own calls, drawn by the window’s agent page; an agent has no use for its own log',
  'agent.retry': 'the window’s «try again» of the agent link, which the launcher also wakes',
  'looks.materialIcons':
    'the list the window’s look picker searches (about 3900 names); an agent sets one with `onart workspace look --icon material:<name>` and lists the names with `onart api looks.materialIcons`',
  'presets.rename':
    'a row of the window’s prompt library; an agent edits its presets through `onart prompts`',
  'presets.update':
    'a row of the window’s prompt library; an agent edits its presets through `onart prompts`',
  'presets.reorder': 'the drag of the window’s prompt library; an agent has no use for an order',
};
