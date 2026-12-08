---
name: onart
description: Generate, edit, upscale and cut out images with Onart, the user's local image studio, and read their likes and comments on frames. Use when a task needs a picture made or changed, a variant, a 2048 upscale or a cutout. Never run ComfyUI or another image model yourself.
---

# Onart — the user's image studio, from any project

Onart is the user's local app: it owns the GPU and models, queues every job, keeps each frame's prompt and seed.

`onart` alone says what the app does and its state; `onart <word> --help` goes deeper.

## Calling it

- `onart <command>` runs anywhere; stdout is one JSON object, help plain text.
  No `onart` in the shell: ask the user.
- Give a long or non-Latin prompt by `--prompt-file prompt.txt` (`-` reads stdin): `& | % ^ < > "` break
  PowerShell and cmd calls.
- A path may be WSL, Windows or relative; files come back as `{ win, wsl }`.
- `onart api` lists the app's procedures by group; `onart api <group.procedure> '<json>'` calls one (JSON also `--input '<json>'`
  or `@file`). `onart skill --reference` prints all.
- MCP: `onart mcp` serves one tool, `onart`, on the command text (`--tools`: twelve); the user turns it on in Settings → «Агент».

## Workflow

1. `onart`: the first line is the state. `Closed`: ask the user to open Onart (`onart up` only when told).
2. `onart models`, `onart project list`. A command naming a project
   takes `--project <slug>`; `run` defaults to `sandbox`. Your own: `onart project add <slug> --root <folder>`.
   `project order` and `workspace order` change the user's order: say so.
   An `unbuilt` `local-…` model of `onart models --catalog` cannot run; `--family` sets its family.
3. `onart run "<prompt>" --project <slug> --count 4 --author agent:<your-project> --wait` answers `{ turnId, warnings, frames }`: one card, first done is main.
   Read `warnings`; judge each PNG. `onart sheet <trn_…> --out <file>`: a contact sheet.
   A repeat returns the cached frame; `--force` makes a new one.
   `--from <frm_…>` re-runs a frame, fitted to another `--model` (same seed; drops in `warnings`). `--init` (`--strength`), `--mask`, `--ref` (files or frame ids)
   work where a mode of `onart models` takes them. `--image <name>=<file>`: its `inputs.images`; `--boxes <file.json>`: its `boxes`.
   `--mask` RED fixes, BLUE removes, GREEN redraws full size (`--detail-strength 0.2..0.8`; `--refine <frm_…>`: only GREEN); `--init --mask` needs no prompt.
   `onart prompt write "<brief>" --image base=<frm_…>`: the helper sees it.
4. `onart pp 2048|cutout|restore|whiten <frm_…> --wait` makes a child frame.
   `onart frames crop <frm_…> --rect l,t,w,h`: a cut; past the edges a job draws the margin.
5. Their word on frames: `onart picks --project <slug>` (likes, dislikes, comments; skip a disliked frame), `onart wait-picks --since <lastSeq>`, and `onart post --project <slug> --message-file note.txt --frame <frm_…>` to answer. Search: `frames list --query`.
6. Else: `onart board`, `onart window` (what is on screen: `show`, `fill`, `undo`, `open`), `onart settings`.
   Models: `onart hardware`, then `onart models install <id> --wait` (`hf-…`: a catalog repo). LoRAs: `onart loras hub [--provider civitai]`,
   `loras install <repo> [file]` (`civitai/<id>`: its key is the user's); `run --lora-recommended` applies its settings.
   Upscalers, restorers, cut-outs: `onart helpers`.
   Engines: `onart environment --update [llama]`. Another PC: `onart transfer export|import settings|gallery`.

## Asking the user

An act with no way back (deleting, purging the trash, clearing the queue, moving frames, importing settings, exporting keys) answers `CONFIRM_NEEDED`. Ask the
user, and only on their yes repeat the same call with `--yes`; in `onart api` too. Never add `--yes` on your own.

## When it fails

An error is `{ "error": { "code", "message", "details"?, "usage"?, "next"? } }`. `usage` is the command's form; `next` is one
command that helps: run it. Exit codes:

- 1 your input was refused: fix it, never resend it.
- 2 a job or the engine failed: `onart logs engine --errors` shows why. `PROVIDER_FAILED` may be charged: never repeat, report.
- 3 `--wait` ran out while the jobs keep running: `onart wait <trn_…>`.
- 4 Onart is not running (`onart up`); with `details.turnId` the job may be queued: `onart jobs --active`.
- 5 cancelled; `details.reason` `paused`: retry after a resume; `--wait` jobs stay queued. 6 no answer after a submit:
  the job may be queued; never repeat it.
- 7 the model is not in memory: `onart load <model>` (or `--if-not-loaded wait`). A `--wait` no load serves ends 7 too: load, or `onart cancel`.
- 8 the user put Onart on maintenance (`details.message` is their words): tell them, never loop.

`onart logs <part>` reads one, `onart report` zips all; Onart closed too. `onart restart [part]` restarts one if no job runs.

## Rules

- A model with `remote` in `onart models` runs on a cloud service and **spends the user's money** per frame: usable only after they
  stored the key and let agents spend (`provider-key-missing`, `agent-cannot-spend`, `spend-limit` past their limit: tell them). Ask before many frames.
- Ids (`prj_…`, `trn_…`, `job_…`, `frm_…`, `ast_…`) come from results; never invent one.
- One request per intent: several seeds in one `run --count`, not a loop. Stopping `run --wait` or `wait` leaves
  its jobs queued; `onart cancel` takes your own off, `onart skip <job_…>` ends a running frame early, kept, `onart more <trn_…> [n]` adds frames to a queued request.
- Onart and the GPU are the user's: `down`, `free`, `pause`, `resume`, `load`, `unload` and the settings only when they asked or
  your task says so. `pause` holds the queue; `resume` runs it, helper starts too; a load it took off needs `onart load`.
  Their prompts (`onart prompts`) and access settings stay put.
- Stay out of Onart's folders: logs, settings, the database and sidecars come only through `onart`.
  Open a picture by its `file`.
- Never delete frames; a deleted project of yours goes to the trash, not for good.
- Report frame ids and paths.
