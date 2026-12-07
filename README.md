<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/onart-logo.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/readme/logo-dark.svg">
  <img alt="Onart" src="assets/readme/logo-dark.svg" width="168">
</picture>

**A local studio for making images with AI. Your pictures, your models, your computer.**

<a href="https://github.com/Onart-app/desktop/releases/latest">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/download-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/readme/download-light.svg">
    <img alt="Download for Windows" src="assets/readme/download-light.svg" width="280">
  </picture>
</a>

[onart-app.github.io](https://onart-app.github.io) · [Releases](https://github.com/Onart-app/desktop/releases) · [Report a problem](CONTRIBUTING.md)

<br>

<img alt="The Onart studio: the gallery on the left, the parameters panel on the right" src="assets/readme/studio.png" width="860">

</div>

> **Onart is in alpha.** It works, but it is young: expect rough edges, and expect things to change between releases.

## What it is

You write a prompt, the studio draws a set of variants, and you keep the ones you like in a gallery of your own. Everything runs
on your computer: the pictures, the settings and the models stay with you.

- Draws from a prompt, edits a picture by a prompt, draws from reference pictures, upscales and cuts an object out of its
  background.
- Keeps every picture as a file with a small JSON note beside it holding the exact settings, so any picture can be repeated or
  changed.
- Organises work in projects and collections, with favourites, comments and saved parameter profiles.
- Has a helper language model, running locally, that writes a prompt from a short idea or describes a picture.
- Takes new models as catalog entries; the studio and its interface stay as they are.
- Speaks Ukrainian and English.

## What it needs

- Windows 10 or 11.
- For local images, an NVIDIA graphics card with driver 580 or newer. AMD (Radeon RX 6000 and newer, Windows 11 only) and
  Intel Arc are not yet verified. Without a graphics card, models on other servers work.
- Drawing is done by [ComfyUI](https://github.com/comfyanonymous/ComfyUI), which Onart installs for itself in its own folder,
  apart from any other ComfyUI on the machine. It is downloaded only when you choose it (about 4 GB). Nothing is loaded into
  memory until a job or an explicit command asks for it.

## Install

1. Download the newest `Onart-Setup-<version>.exe` from the [latest release](https://github.com/Onart-app/desktop/releases/latest).
2. Optionally check it: the release carries `SHA256SUMS` and the installer's own `.sha256` file.
3. Run it. It installs for your user only and asks for no administrator rights. The installer is not signed, so Windows
   SmartScreen may warn you: choose _More info_, then _Run anyway_.

**Updates** arrive the same way. When a newer release is published, the app shows it and the **Оновити** (Update) button installs
it.

## Models and licences

Onart ships no model. You choose the models you want, and each one comes under its own licence, which is yours to read and
accept; some are free for personal use only. Onart shows the licence before it downloads a model.

## Using it

Open Onart's window, or open the same studio in a browser tab on the computer or on a phone on the same network. Choose a model,
write a prompt, set the parameters and press generate; the variants arrive in the gallery, where you look at them, mark favourites
and send them on. A setting takes effect at once; nothing asks for a restart.

AI agents use the same studio through three doors: the command line (`onart --help` lists every command), an MCP server
(`onart mcp`) that lets an agent in an editor or a chat client call the studio as a tool, and the `onart` skill, a short guide
that teaches an agent the commands.

## Build it yourself

The studio is written in TypeScript: a Hono server, a Vue web app and a thin Electron shell. You need Windows, Node 26.12.0 and
pnpm (corepack reads the version from `package.json`):

```
corepack enable
pnpm install --frozen-lockfile
pnpm verify                       # lint, types and tests; no GPU needed
node scripts/build-installer.ts   # the installer, in .cache/installer
```

The build scripts keep their temp files and caches off the system drive; run them with `TEMP` and `TMP` set to a folder on another
drive. [CONTRIBUTING.md](CONTRIBUTING.md) has a one-screen map of the code.

## Licence

Copyright (C) 2026 Miliday

Onart is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is distributed in the
hope that it will be useful, but without any warranty. The full text is in [LICENSE](LICENSE); the parts that come from others,
with their licences, are named in [NOTICE](NOTICE).
