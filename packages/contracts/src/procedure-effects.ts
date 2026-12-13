/**
 * What each procedure of `apiContract` does to the studio: `read`, `change` or `destroy`, which `onart api` and the MCP
 * tools `api_read` / `api_change` are built from. `access.test.ts` fails when a procedure of the contract is missing from the table.
 */

/** What a procedure does to the studio: `read` changes nothing, `change` queues work or writes, `destroy` loses data or work. */
export const PROCEDURE_EFFECTS = ['read', 'change', 'destroy'] as const;
/** What a procedure does to the studio. */
export type ProcedureEffect = (typeof PROCEDURE_EFFECTS)[number];

/**
 * What each procedure does. `read` changes nothing in the studio (a look at the LLM server or Hugging Face counts); `change`
 * queues work, writes, moves, loads, stops or opens something, and can be undone or repeated (`jobs.cancel` and `system.shutdown`
 * are changes: a job is submitted again, the studio started again); `destroy` ends something for good (a project, files, the
 * queue, a saved profile or text). Names are written one per line, sorted, so
 * two branches that add names do not conflict on a line; `access.test.ts` fails when a procedure of the contract is in none
 * of them or in two. The prompt helper (`prompt.*`) is a `change`: it runs on the local LLM through the GPU lane, so work is queued.
 */
const NAMES_BY_EFFECT: Readonly<Record<ProcedureEffect, string>> = {
  read: `
    agent.calls
    agent.skill
    agent.status
    anonymous.status
    board.get
    collections.list
    draft.get
    environment.status
    events
    frames.areas
    frames.get
    frames.list
    folders.room
    folders.status
    frames.versions
    gallery.room
    gallery.status
    generate.size
    helpers.detail
    helpers.facets
    helpers.list
    https.status
    jobs.get
    jobs.list
    llm.hubDetail
    llm.hubFacets
    llm.hubList
    llm.installed
    llm.models
    llm.server
    looks.materialIcons
    loras.hubDetail
    loras.hubFacets
    loras.hubList
    loras.list
    loras.recommended
    memory.status
    models.catalog
    models.catalogFacets
    models.detail
    models.downloads
    models.endedDownloads
    models.files
    models.list
    picks.list
    presets.list
    profiles.list
    projects.contents
    projects.list
    queue.status
    report.preview
    report.status
    settings.folders
    settings.get
    settings.prompts
    settings.testLlm
    storage.usage
    transfer.galleryContents
    transfer.previewGallery
    transfer.previewSettings
    transfer.status
    cloud.spend
    cloud.check
    system.hardware
    system.health
    system.status
    threads.get
    turns.list
    turns.sheet
    update.check
    update.status
    workspaces.contents
    workspaces.list
  `,
  change: `
    ui.command
    ui.log
    ui.reply
    anonymous.start
    agent.report
    agent.retry
    assets.import
    assets.upload
    board.note.add
    board.note.delete
    board.note.edit
    board.place
    board.unplace
    collections.add
    collections.put
    collections.rename
    collections.take
    draft.set
    environment.cancel
    environment.install
    environment.sync
    folders.cancel
    folders.move
    frames.arrange
    frames.comment
    frames.crop
    frames.detach
    frames.dragFile
    frames.duplicate
    frames.favorite
    frames.import
    frames.move
    frames.order
    frames.restore
    frames.reveal
    frames.setMain
    frames.trash
    frames.vote
    gallery.move
    generate.more
    generate.submit
    helpers.cancel
    helpers.download
    helpers.openFolder
    helpers.undoDelete
    jobs.cancel
    jobs.skip
    llm.cancel
    llm.cancelDownload
    llm.download
    llm.openFolder
    llm.restart
    llm.undoDelete
    loras.cancelDownload
    loras.download
    loras.openFolder
    loras.setTriggerWords
    loras.undoDelete
    memory.cancel
    memory.load
    memory.unload
    models.cancelDownload
    models.deleteLeftover
    models.dismissFailed
    models.download
    models.install
    models.openFolder
    models.revealFile
    models.undoDelete
    postprocess.run
    presets.rename
    presets.reorder
    presets.restoreBuiltin
    presets.save
    presets.update
    profiles.rename
    profiles.save
    profiles.update
    projects.add
    projects.order
    projects.pin
    projects.relocate
    projects.rename
    projects.undelete
    prompt.correct
    prompt.describe
    prompt.detail
    queue.pause
    queue.resume
    report.export
    settings.openFolder
    settings.set
    system.free
    system.load
    system.shutdown
    system.startEngine
    system.stopEngine
    threads.ensure
    transfer.cancel
    transfer.exportGallery
    transfer.exportSettings
    transfer.importGallery
    transfer.importSettings
    turns.post
    update.apply
    update.cancel
    workspaces.add
    workspaces.moveProject
    workspaces.order
    workspaces.rename
    workspaces.setLook
    workspaces.setStorage
  `,
  destroy: `
    anonymous.end
    collections.delete
    frames.purge
    helpers.delete
    llm.delete
    llm.deleteFile
    loras.delete
    models.delete
    models.deleteFile
    presets.delete
    profiles.delete
    projects.delete
    queue.clear
    storage.emptyTrash
    storage.removeBuild
    workspaces.delete
  `,
};

const EFFECT_OF_PROCEDURE: ReadonlyMap<string, ProcedureEffect> = new Map(
  PROCEDURE_EFFECTS.flatMap((effect) =>
    NAMES_BY_EFFECT[effect]
      .split(/\s+/)
      .filter((name) => name !== '')
      .map((name) => [name, effect] as const),
  ),
);

/** Every procedure with an effect, in no order. */
export const EFFECT_PROCEDURES: readonly string[] = [...EFFECT_OF_PROCEDURE.keys()];

/** What `procedure` (dotted) does; undefined for a name that is not a procedure. */
export const procedureEffect = (procedure: string): ProcedureEffect | undefined =>
  EFFECT_OF_PROCEDURE.get(procedure);
