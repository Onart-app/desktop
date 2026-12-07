import { common } from './common.ts';
import { installer } from './installer.ts';
import { app } from './web/app.ts';
import { pGuard } from './web/pages/p-guard.ts';
import { pSettings } from './web/pages/p-settings.ts';
import { pStudio } from './web/pages/p-studio.ts';
import { agent } from './web/entities/agent.ts';
import { collection } from './web/entities/collection.ts';
import { diffusion } from './web/entities/diffusion.ts';
import { downloads } from './web/entities/downloads.ts';
import { environment } from './web/entities/environment.ts';
import { frame } from './web/entities/frame.ts';
import { cloud } from './web/entities/cloud.ts';
import { galleryMove } from './web/entities/gallery-move.ts';
import { helpers } from './web/entities/helpers.ts';
import { llm } from './web/entities/llm.ts';
import { localModels } from './web/entities/local-models.ts';
import { lora } from './web/entities/lora.ts';
import { memory } from './web/entities/memory.ts';
import { modelFiles } from './web/entities/model-files.ts';
import { project } from './web/entities/project.ts';
import { settings } from './web/entities/settings.ts';
import { storage } from './web/entities/storage.ts';
import { workspace } from './web/entities/workspace.ts';
import { compose } from './web/features/compose.ts';
import { frameActions } from './web/features/frame-actions.ts';
import { frameImport } from './web/features/frame-import.ts';
import { memoryActions } from './web/features/memory-actions.ts';
import { modelDelete } from './web/features/model-delete.ts';
import { queueActions } from './web/features/queue-actions.ts';
import { settingsNav } from './web/features/settings-nav.ts';
import { shellLayout } from './web/features/shell-layout.ts';
import { transfer } from './web/features/transfer.ts';
import { windowDoor } from './web/features/window-door.ts';
import { cCertInstall } from './web/widgets/c-cert-install.ts';
import { cGallery } from './web/widgets/c-gallery.ts';
import { cParamsPanel } from './web/widgets/c-params-panel.ts';
import { cPreview } from './web/widgets/c-preview.ts';
import { cProjectsPanel } from './web/widgets/c-projects-panel.ts';
import { cSettingsAgent } from './web/widgets/c-settings-agent.ts';
import { cSettingsApp } from './web/widgets/c-settings-app.ts';
import { cSettingsCloud } from './web/widgets/c-settings-cloud.ts';
import { cSettingsCredits } from './web/widgets/c-settings-credits.ts';
import { cSettingsDisk } from './web/widgets/c-settings-disk.ts';
import { cSettingsEnvironment } from './web/widgets/c-settings-environment.ts';
import { cSettingsFolders } from './web/widgets/c-settings-folders.ts';
import { cSettingsHelperPicks } from './web/widgets/c-settings-helper-picks.ts';
import { cSettingsHelpers } from './web/widgets/c-settings-helpers.ts';
import { cSettingsHistory } from './web/widgets/c-settings-history.ts';
import { cSettingsKeys } from './web/widgets/c-settings-keys.ts';
import { cSettingsLlm } from './web/widgets/c-settings-llm.ts';
import { cSettingsLoras } from './web/widgets/c-settings-loras.ts';
import { cSettingsMemory } from './web/widgets/c-settings-memory.ts';
import { cSettingsModels } from './web/widgets/c-settings-models.ts';
import { cSettingsNav } from './web/widgets/c-settings-nav.ts';
import { cSettingsNetwork } from './web/widgets/c-settings-network.ts';
import { cSettingsPrompts } from './web/widgets/c-settings-prompts.ts';
import { cSettingsSources } from './web/widgets/c-settings-sources.ts';
import { cSettingsUpdate } from './web/widgets/c-settings-update.ts';
import { cTopBar } from './web/widgets/c-top-bar.ts';
import { cUpdateModal } from './web/widgets/c-update-modal.ts';
import { api } from './web/shared/api.ts';
import { ui } from './web/shared/ui.ts';
import { actHistory } from './web/shared/lib/act-history.ts';
import { catalogQuery } from './web/shared/lib/catalog-query.ts';
import { conflictLines } from './web/shared/lib/conflict-lines.ts';
import { creditWords } from './web/shared/lib/credit-words.ts';
import { engineWords } from './web/shared/lib/engine-words.ts';
import { fitWords } from './web/shared/lib/fit-words.ts';
import { format } from './web/shared/lib/format.ts';
import { hubInstalled } from './web/shared/lib/hub-installed.ts';
import { hubSlot } from './web/shared/lib/hub-slot.ts';
import { hubWords } from './web/shared/lib/hub-words.ts';
import { imageFiles } from './web/shared/lib/image-files.ts';
import { lanWords } from './web/shared/lib/lan-words.ts';
import { license } from './web/shared/lib/license.ts';
import { seedNames } from './web/shared/lib/seed-names.ts';
import { plural } from './web/shared/lib/plural.ts';
import { portField } from './web/shared/lib/port-field.ts';
import { profileWords } from './web/shared/lib/profile-words.ts';
import { refusals } from './web/shared/lib/refusals.ts';
import { remoteDoor } from './web/shared/lib/remote-door.ts';
import { shortcuts } from './web/shared/lib/shortcuts.ts';
import { httpsCheckPage } from './server/http/https-check-page.ts';
import { busyWarning } from './shell/busy-warning.ts';
import { crashPage } from './shell/crash-page.ts';
import { dataFolderBox } from './shell/data-folder-box.ts';
import { noticePage } from './shell/notice-page.ts';
import { quit } from './shell/quit.ts';
import { shellPage } from './shell/shell-page.ts';
import { startPage } from './shell/start-page.ts';
import { tray } from './shell/tray.ts';

/**
 * The Ukrainian tree, the source of every language: `common` (words more than one place says), `web` (the SPA, its files
 * mirror the folders of `apps/web/src`), `shell` (the Electron shell) and `installer`. A slice's words live in its own
 * mirror file; this index only lists them. English is typed by it (`en/index.ts`).
 */
export const uk = {
  common,
  installer,
  web: {
    app,
    pages: {
      pGuard,
      pSettings,
      pStudio,
    },
    entities: {
      agent,
      cloud,
      collection,
      diffusion,
      downloads,
      environment,
      frame,
      galleryMove,
      helpers,
      llm,
      localModels,
      lora,
      memory,
      modelFiles,
      project,
      settings,
      storage,
      workspace,
    },
    features: {
      compose,
      frameActions,
      frameImport,
      memoryActions,
      modelDelete,
      queueActions,
      settingsNav,
      shellLayout,
      transfer,
      windowDoor,
    },
    widgets: {
      cCertInstall,
      cGallery,
      cParamsPanel,
      cPreview,
      cProjectsPanel,
      cSettingsAgent,
      cSettingsApp,
      cSettingsCloud,
      cSettingsCredits,
      cSettingsDisk,
      cSettingsEnvironment,
      cSettingsFolders,
      cSettingsHelperPicks,
      cSettingsHelpers,
      cSettingsHistory,
      cSettingsKeys,
      cSettingsLlm,
      cSettingsLoras,
      cSettingsMemory,
      cSettingsModels,
      cSettingsNav,
      cSettingsNetwork,
      cSettingsPrompts,
      cSettingsSources,
      cSettingsUpdate,
      cTopBar,
      cUpdateModal,
    },
    shared: {
      api,
      ui,
      lib: {
        actHistory,
        catalogQuery,
        conflictLines,
        creditWords,
        engineWords,
        fitWords,
        format,
        hubInstalled,
        hubSlot,
        hubWords,
        imageFiles,
        lanWords,
        license,
        seedNames,
        plural,
        portField,
        profileWords,
        refusals,
        remoteDoor,
        shortcuts,
      },
    },
  },
  server: {
    http: {
      httpsCheckPage,
    },
  },
  shell: {
    busyWarning,
    crashPage,
    dataFolderBox,
    noticePage,
    quit,
    shellPage,
    startPage,
    tray,
  },
};
