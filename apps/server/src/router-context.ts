import type { ActDownloads } from './act-downloads.ts';
import type { AnonymousScope } from './anonymous-scope.ts';
import type { SpendSide } from './cloud-spend.ts';
import type { ModelDeletionRoutes } from './model-deletion.ts';
import type { StudioConfig } from './config.ts';
import type { EnvironmentProcedures } from './environment.ts';
import type { DiffusionHubRoutes } from './diffusion-hub.ts';
import type { EndedDownloadsRoutes } from './ended-downloads.ts';
import type { EngineSetup } from './engines.ts';
import type { HelperHubRoutes } from './helper-hub.ts';
import type { LlmHubRoutes } from './llm-hub.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type { WiredMcp } from './mcp-runtime.ts';
import type { LoraHubRoutes } from './lora-hub.ts';
import type { MemoryRoutes } from './memory-side.ts';
import type { WiredLoras } from './loras.ts';
import type { ModelFilesRoutes } from './model-files.ts';
import type { PreviewCache } from './preview-cache.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { SettingsStore } from './settings.ts';
import type { Stores } from './stores.ts';
import type { ChosenVariantsOf } from './submit-support.ts';
import type { DiskStatus, JobId, ShutdownReason, ShutdownResult } from '@onart/contracts';
import type {
  AdapterRegistry,
  DecoderFacts,
  EventBus,
  FileRevealer,
  FolderOpener,
  FolderFacts,
  GpuProbe,
  LorasBlockReport,
  MaterialSource,
  MemoryProbe,
  MissingFiles,
  JobParts,
  MoveFolder,
  MoveGallery,
  ReadHardware,
  Scheduler,
  UpdateGate,
} from '@onart/core';

/** What the router's use cases are built from. */
export interface RouterContext {
  config: StudioConfig;
  /** Gives the studio version and the folders the output-root policy keeps frames out of. */
  layout: RuntimeLayout;
  stores: Stores;
  /** The preview cache `getPreview` and the purge of `frames.purge` share (its folder and running encodes). */
  previewCache: PreviewCache;
  bus: EventBus;
  setup: EngineSetup;
  adapters: AdapterRegistry;
  gpu: GpuProbe;
  /** The studio's ONE memory probe (the status answers read it). */
  memory: MemoryProbe;
  /** The studio's ONE reader of the PC's hardware: `system.status` shows its short read, `system.hardware` the whole one. */
  hardware: ReadHardware;
  scheduler: Scheduler;
  /** Starts the job of a local procedure (`whiten`) beside the scheduler: no engine, no GPU lane. */
  runLocal: (id: JobId) => void;
  /** The memory's routes: `memory.*`, the `system.load` / `system.free` aliases and the submits' view. */
  modelMemory: MemoryRoutes;
  /** The parts a job's graph loads, for the submits (`makeJobParts`, recorded with their engine). */
  partsOf: JobParts;
  loras: WiredLoras;
  /** The live `models.variants` of a model, read at each submit. */
  chosenVariants: ChosenVariantsOf;
  /** What the engine reported of held models' latents: `models.list` says each model's preview decoder from it. */
  decoderFacts: DecoderFacts;
  /** The submit guard that finds the chosen model files missing. */
  missingFiles: MissingFiles;
  environment: EnvironmentProcedures;
  /** The folders at rest behind `settings.folders`. */
  folders: FolderFacts;
  modelFiles: ModelFilesRoutes;
  /** The deletes of downloaded files and their undo. */
  deletion: ModelDeletionRoutes;
  /** `loras.hubList | hubFacets | hubDetail | download | cancelDownload`. */
  loraHub: LoraHubRoutes;
  /** `llm.hubList | hubFacets | hubDetail | download | cancelDownload`. */
  llmHub: LlmHubRoutes;
  /** `helpers.list | facets | detail | download | cancel | openFolder`. */
  helperHub: HelperHubRoutes;
  /** The acts' files on the download chain (the update's installers, the engines' archives and zips): `models.downloads` lists them. */
  actDownloads: ActDownloads;
  /** `models.catalog | catalogFacets | detail`. */
  diffusionHub: DiffusionHubRoutes;
  /** `models.endedDownloads | dismissFailed | deleteLeftover`. */
  endedDownloads: EndedDownloadsRoutes;
  /** The studio's llama-server runtime: the prompts run inside its lease, `llm.installed | server | restart | openFolder` call it. */
  llm: WiredLlm;
  /** The MCP server's runtime: `agent.status` reads it. */
  mcp: WiredMcp;
  /** `gallery.status | move`. */
  galleryMove: MoveGallery;
  /** `folders.status | move | cancel | room`: the models and engine folders' move. */
  folderMove: MoveFolder;
  /** The live settings (built first: the model folders, the engine's yaml and the output-root policy read them). */
  settings: SettingsStore;
  /** The money side of the cloud models: the prices, the monthly limit and sum, the record of the paid calls. */
  spend: SpendSide;
  revealer: FileRevealer;
  folderOpener: FolderOpener;
  /** Google as the Material icons' source (`looks.materialIcons`); the real one unless a test brings its own. */
  material?: MaterialSource | undefined;
  readDisks: () => Promise<DiskStatus[]>;
  /** Hears a file a frame move could not clean up (a cross-drive move that could not unlink its source); the log. */
  warn: (message: string, details: Record<string, unknown>) => void;
  /** Hears what each helper call's `<loras>` block came to: one log line, no card text. */
  onLorasBlock: (info: LorasBlockReport) => void;
  shutdown: (reason?: ShutdownReason) => ShutdownResult;
  /** Hears a job of the anonymous session its engine could not forget: the session's own log. */
  onForgetFailed: (jobId: JobId, error: unknown) => void;
  /** What an agent may not reach: the one scope the router, the logs and the work side share. */
  scope: AnonymousScope;
  stopping: AbortSignal;
  /** The update's door: while the act copies and stops, a new submit, helper call or session frame is refused (`CONFLICT` `updating`). */
  updating: UpdateGate;
}
