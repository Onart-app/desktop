import { REMOTE_SERVICE_IDS } from '@onart/contracts';

import type { ConfigFileSchema } from './config.ts';
import type { SectionCarry, TableCarry, TransferTable } from '@onart/core';
import type { z } from 'zod';

/** Every section of `config.json`: the type fails a section the table leaves out. */
type Sections = { readonly [Key in keyof z.input<typeof ConfigFileSchema>]-?: SectionCarry };

/**
 * What the settings file carries of `config.json`, section by section. A new section does not compile until it has its row, and
 * a key named like a secret or a path inside a carried section fails the gate's check (`transfer-table.test.ts`) until the row
 * lists it.
 */
const SECTIONS: Sections = {
  version: { carry: 'pc', why: "the shape of this PC's file, set by the build that wrote it" },
  ports: { carry: 'pc', why: 'the ports free on this PC' },
  allowedHosts: { carry: 'pc', why: "this PC's network names" },
  modelDirs: { carry: 'pc', why: 'a retired list of folders of this PC' },
  loras: { carry: 'pc', why: 'the LoRA drop folder is a folder of this PC' },
  queue: { carry: 'pc', why: "the VRAM floor and idle defaults follow this PC's card" },
  memory: { carry: 'settings' },
  history: { carry: 'settings' },
  keys: { carry: 'settings' },
  remote: { carry: 'pc', why: "what other devices may do on this PC's studio" },
  sourceKeys: { carry: 'secret' },
  update: { carry: 'settings' },
  cloud: {
    carry: 'settings',
    // a connection holds its key, so the connections go only with the keys
    secrets: [...REMOTE_SERVICE_IDS, 'connections', 'connectionsMade'],
  },
  previews: { carry: 'settings' },
  storage: { carry: 'settings' },
  helpers: { carry: 'settings' },
  // the start flags may name the other PC's folders and fit its hardware
  engine: { carry: 'settings', local: ['flags'] },
  // which profile each workspace uses is bound to this studio's workspace ids
  prompts: { carry: 'settings', local: ['assign'] },
  // an assistant server holds its key, so the servers (and which of them is in use) go only with the keys
  llm: {
    carry: 'settings',
    secrets: ['apiKey', 'servers', 'serversMade', 'active'],
    local: ['launch', 'flags'],
  },
  paths: { carry: 'pc', why: 'the folders of this PC' },
  network: { carry: 'pc', why: "whether this PC's studio is open to other devices" },
  devices: {
    carry: 'pc',
    why: "whether each model's text encoder runs on this PC's card or processor",
  },
  models: { carry: 'settings' },
  agent: { carry: 'pc', why: "the agents' door of this PC: its switch and port" },
  access: {
    carry: 'pc',
    why: "the password of this PC's door, kept only as its hash; never leaves the PC",
  },
};

/** What the two files carry of the database, table by table; the gate's check fails a table it does not name. */
const TABLES: Readonly<Record<string, TableCarry>> = {
  studio_meta: { carry: 'pc', why: "the database's own record" },
  schema_version: { carry: 'pc', why: "the database's own record of its migrations" },
  events: { carry: 'pc', why: "this studio's event log" },
  agent_calls: { carry: 'pc', why: "the agents' call log of this PC" },
  spend_entries: { carry: 'pc', why: 'the money spent from this PC, never changed or removed' },
  lora_origins: { carry: 'pc', why: "where this PC's LoRA files came from" },
  llm_origins: { carry: 'pc', why: "where this PC's assistant models came from" },
  helper_origins: { carry: 'pc', why: "where this PC's helper models came from" },
  model_origins: { carry: 'pc', why: "where this PC's model files came from" },
  presets: { carry: 'library', projectRowsInGallery: true },
  profiles: { carry: 'library' },
  lora_trigger_words: { carry: 'library' },
  workspaces: { carry: 'gallery' },
  projects: { carry: 'gallery' },
  threads: { carry: 'gallery' },
  turns: { carry: 'gallery' },
  jobs: { carry: 'gallery' },
  frames: { carry: 'gallery' },
  assets: { carry: 'gallery' },
  collections: { carry: 'gallery' },
  collection_frames: { carry: 'gallery' },
  board_sections: { carry: 'gallery' },
  board_cards: { carry: 'gallery' },
  board_notes: { carry: 'gallery' },
  pick_journal: { carry: 'gallery' },
};

/** The one table of what the settings and gallery files carry: every surface of the transfer reads it. */
export const TRANSFER_TABLE: TransferTable = { sections: SECTIONS, tables: TABLES };
