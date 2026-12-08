/**
 * The procedures that hold no studio state of the session and name none, by why they are not called: each reason lists its
 * procedures, separated by spaces.
 */
const STATELESS_BY_REASON: Readonly<Record<string, string>> = {
  'the engine install': 'environment.cancel environment.install environment.sync',
  'the support report’s file, which a walk would write into the PC’s own Downloads folder (report-api.test.ts proves its answer)':
    'report.export',
  'the app’s own update, which waits for the studio’s work (a session that holds frames is some) and touches no frame':
    'update.apply update.cancel',
  'a catalog download':
    'helpers.cancel helpers.download llm.cancelDownload llm.download loras.cancelDownload loras.download models.cancelDownload models.deleteLeftover models.dismissFailed models.download models.downloads models.endedDownloads models.install',
  'Hugging Face, OpenModelDB and GitHub':
    'helpers.detail helpers.facets helpers.list llm.hubDetail llm.hubFacets llm.hubList loras.hubDetail loras.hubFacets loras.hubList models.catalog models.catalogFacets models.detail',
  'a model or LoRA file':
    'helpers.delete helpers.undoDelete llm.delete llm.deleteFile llm.undoDelete loras.delete loras.setTriggerWords loras.undoDelete models.delete models.deleteFile models.undoDelete',
  'Explorer on a model folder, on the user’s screen':
    'helpers.openFolder llm.openFolder loras.openFolder models.openFolder models.revealFile settings.openFolder',
  'the shared models and engines (memory stays shared)':
    'memory.cancel memory.load memory.unload system.free system.load system.startEngine system.stopEngine llm.restart',
  'what an installed LoRA file’s own header and card recommend, which hold nothing of the session':
    'loras.recommended',
  'the user’s saved texts and profiles':
    'presets.delete presets.list presets.rename presets.reorder presets.restoreBuiltin presets.save presets.update profiles.delete profiles.rename profiles.save profiles.update',
  'the board’s notes, whose ids no session ever holds (an edit or a delete names a note alone)':
    'board.note.delete board.note.edit',
  'the user’s collections, which hold no frame of the session (a rename names a collection alone)':
    'collections.delete collections.rename',
  'the settings, the MCP switch and the LLM source':
    'agent.retry settings.set settings.testLlm llm.models cloud.check',
  'the queue: the clear and the stop of the studio keep the session by their own tests (anonymous-closed-api.test.ts)':
    'queue.clear system.shutdown',
  'a name check that never shows the session (anonymous-api.test.ts)': 'workspaces.add',
  'the settings and gallery files, read from and added to studio.db alone, which holds no row of the session':
    'transfer.cancel transfer.exportGallery transfer.exportSettings transfer.galleryContents transfer.importGallery transfer.importSettings transfer.previewGallery transfer.previewSettings transfer.status',
  // the user-only procedures `onart` and `onart mcp` still call (`AGENT_PLUMBING_PROCEDURES`)
  'the event stream, walked as a stream (live and replayed)': 'events',
  'a failed command’s outcome, an error code alone': 'agent.report',
};

/** Every procedure of {@link STATELESS_BY_REASON}. */
export const STATELESS_PROCEDURES: readonly string[] = Object.values(STATELESS_BY_REASON).flatMap(
  (names) => names.split(' '),
);
