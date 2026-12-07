# Contributing to Onart

Thank you for looking. Onart is an alpha: small, focused changes and clear bug reports help most. For a larger change, open an
issue first and say what you want to do, so the work is not lost.

## How the code is laid out

```
contracts  ->  core  ->  infra  ->  apps/server  ->  apps/web, apps/cli, apps/shell
```

- `packages/contracts`: the shapes (Zod) and the API's contract (oRPC). Everything else imports from here; it imports nothing of ours.
- `packages/core`: the domain and the use cases. It does no I/O: it talks to the world through ports (interfaces) it declares.
- `packages/infra`: implements the ports: SQLite, files, ComfyUI, `llama-server`, Hugging Face.
- `apps/server`: wires core to infra and serves the API (Hono). `apps/web` is the Vue app, `apps/cli` the `onart` command and its MCP
  server, `apps/shell` the thin Electron shell.
- `adapters/*`: one folder per model family. A model is a catalog entry behind the `Engine` port; the rest of the code never names one.
- `packages/i18n`: every word a person reads, in Ukrainian and English. A text lands in both languages in one change.
- `engines/comfy`: the pinned ComfyUI install and the node pack that runs inside it.
- `scripts`: the build, the installer, the smoke runs and the checks.

ESLint enforces the arrows: a package that imports against the direction fails the lint.

## Before you send a change

You need Windows, Node 26.12.0 and pnpm (`corepack enable`).

```
pnpm install --frozen-lockfile
pnpm verify
```

`pnpm verify` runs the lint, the type check and every test. It needs no GPU: the tests use fakes. A change that adds behaviour
adds a test for it; a test earns its place by catching a fault someone would meet. Comments say why, not what, and every export
has a TSDoc comment.

## Licence of your contribution

Onart is under GPL-3.0-or-later and your contribution comes in under the same licence (inbound = outbound). Sign each commit off
with the [Developer Certificate of Origin](https://developercertificate.org/):

```
git commit -s
```

That adds a `Signed-off-by:` line with your name and the address you commit with. Commits are expected to use your GitHub noreply
address (Settings, Emails, _Keep my email addresses private_): the checks of this repository refuse a commit that carries any
other address.

## Reporting a security problem

Do not open a public issue; see [SECURITY.md](SECURITY.md).
