/**
 * What the server tells every client at the start (`McpServer` `instructions`): the order of the tools
 * and the rules of the shared GPU, so MCP needs no skill. Claude Code cuts at 4,096 characters; a test
 * holds this under `MAX_INSTRUCTIONS_CHARS`.
 */
export const INSTRUCTIONS = `Onart is the user's local image studio on this PC. One GPU, shared with the user, Blender and Photoshop; the
The user's jobs go first. Everything you make lands in his gallery.

Order: studio (is it up, what is queued) → projects (the user's collections; generate defaults to sandbox; workspaces group them) → models (modes,
aspects; "loras" for LoRA names and trigger words; "profiles" for his saved ones; "catalog" for what the user could download) → generate (wait: true gives frames) → frames
(get, sheet, preview: true to look) → postprocess.

Rules:
- One request per intent: several seeds in one generate, never a loop of calls.
- A wait that runs out returns status "running" and turnId: call jobs {action: "wait", turn}. Never submit the
  same request again; after NO_ANSWER (or STUDIO_UNREACHABLE with a turnId), look at jobs {action: "list", active: true}.
- Errors carry code and hint. INVALID_INPUT, NOT_FOUND, CONFLICT, UNSUPPORTED_BY_MODEL: fix the call.
  STUDIO_UNREACHABLE: the studio is not running, tell the user.
  MAINTENANCE (exit 8, details.message is the user's): tell your user, wait, never retry. GPU_BUSY, ENGINE_*: report, do not loop.
- Image inputs (refs, init, mask): frm_/ast_ ids or absolute file paths. Paths come back as {win, wsl}: use the form your tools read.
- Put a LoRA's trigger words in the prompt; any language works.
- Sign your work: author "agent:<project>" (default: your project folder's name).
- feed: read the user's votes and comments (picks, wait_picks) and answer with post, naming the frames.
- MODEL_NOT_LOADED (exit 7): the model is not in memory and nothing was queued. Load it (studio {action: "load", model}) only if your brief allows, else report it; or pass ifNotLoaded: "wait".
- studio {action: "skill"}: the guide. api_read {procedure: "list"} / api_change: other procedures; a delete for good, a queue clear or a gallery move: ask the user, then yes: true.
- Pause, resume, free, load, unload: only if asked or your brief allows.`;

/** The most characters of `INSTRUCTIONS` (the client's cut is 4,096). */
export const MAX_INSTRUCTIONS_CHARS = 2000;
