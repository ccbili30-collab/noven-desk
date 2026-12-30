# Noven Desk

**A local-first spatial creation desk and desktop collaboration studio.**

Noven Desk turns ordinary folders on your machine into a calm, spatial desk where you can organize files as stickers, write and edit Markdown documents directly on disk, preview live web works, and collaborate transparently with AI coding and writing assistants—without vendor lock-in or hidden database formats.

---

## Highlights

- **Real folders, real files**: Open any local folder in place. Files and subfolders stay as plain files on disk; Noven only keeps lightweight layout metadata alongside your workspace.
- **Spatial desk & theme pages**: Arrange stickers freely, resize cards, promote folders into tabbed theme workbenches, and undo/redo layout changes without moving originals.
- **Dual-mode document editor**: Switch seamlessly between formatted rich-text reading/editing and raw Markdown source, with line-level links, image width handles, unified undo history, and automatic draft recovery.
- **Visible AI collaboration**: Watch connected assistants read files, run commands, and apply edits directly on your desk—pause, inspect diffs, take over at any line, or revoke permissions at any time.
- **Live work preview**: Open local HTML pages, images, and videos right on the canvas and hand off or reclaim interactive control during a conversation.
- **Built-in engineering tools**: Launch recognized project commands from action stickers, open local terminals, create isolated Git worktrees, preview changes side by side, and selectively adopt diffs back to your main folder.

---

## Architecture & Repository Layout

Noven Desk is structured as two cleanly decoupled layers:

```text
noven-desk/
├── noven/              # Core spatial canvas, studio backend, document editor, and standalone Electron app
│   ├── src/            # Frontend studio UI, workbench editors, local workspace services, and agent protocol
│   ├── assets/         # Built-in artwork, agent adapters, and workspace MCP tools
│   ├── scripts/        # Build, launch, preview, showroom, and packaging scripts
│   ├── tests/          # Automated unit, web, and desktop checks
│   └── licenses/       # Upstream and embedded library license texts
├── native/             # Reproducible native desktop shell built from pinned upstream source + patches
│   ├── distribution.json  # Pinned upstream commit, app metadata, and release identity
│   ├── patches/        # Reproducible source & test patches applied onto upstream
│   └── scripts/        # Source preparation, local signing, build, isolation checks, and archiving
├── 启动诺文.command     # macOS double-click launcher (prefers installed/signed app, falls back to source)
├── 启动开发版.command   # macOS double-click launcher (rebuilds and starts native desktop from source)
├── 启动网页预览.command # macOS double-click launcher (starts local web preview)
├── LICENSE             # MIT License
└── NOTICE              # Upstream acknowledgments and third-party license disclosures
```

---

## Platform Support & Prerequisites

| Target | Supported Platforms | Prerequisites |
|---|---|---|
| **Standalone Canvas (Web Preview & Electron Desktop)** (`noven/`) | macOS, Linux, Windows | Node.js `^22.19.0` or `>=24`, npm *(plus a local C++ build toolchain if `node-pty` needs native compilation)* |
| **Full Native Desktop Build** (`native/` + `noven/`) | macOS Apple Silicon (`arm64`) | Node.js **24.x**, npm, pnpm, Git (with GitHub access), Xcode Command Line Tools (`swift`), Rust (`cargo` / `rustup`), ~10 GB free disk space, >=8 GB available RAM |

---

## Quick Start

### Option 1: Standalone Canvas (Web Preview or Desktop Window)

Works out of the box on macOS, Linux, and Windows with no signing setup required. First launch automatically runs `npm ci` inside `noven/` and compiles the bundle.

```sh
# 1. Start the local browser preview
node noven/scripts/launch.mjs web

# 2. Or launch the standalone Electron desktop window
node noven/scripts/launch.mjs desktop

# 3. Run the automated test suite
node noven/scripts/launch.mjs test
```

> Additional commands inside `noven/`: `node scripts/launch.mjs dev:desktop` (rebuild & open desktop), `node scripts/launch.mjs build` (typecheck & build), `node scripts/launch.mjs package` (local platform package). See [`noven/README.md`](noven/README.md) for full details.

---

### Option 2: Full Native Desktop App (macOS Apple Silicon)

The full native desktop app combines the `noven/` spatial canvas with a multi-session native desktop shell reconstructed from `native/distribution.json` and `native/patches/`.

#### A. Run from source (development workflow)

```sh
# 1. Fetch pinned upstream engine source and apply Noven Desk patches into native/engine/
node native/scripts/prepare.mjs

# 2. Install canvas dependencies
(cd noven && npm ci)

# 3. Install native desktop engine dependencies
(cd native/engine && pnpm install --frozen-lockfile)

# 4. Build both layers and launch the development desktop window
node native/scripts/start-source.mjs --build
```

> The source development build stores isolated profile data under `~/Library/Application Support/Noven Source` so it does not overwrite your installed app data.

#### B. Build a signed local macOS `.app` and release archive

Packaging requires a local code-signing identity (no paid Apple Developer account is needed—`mac-signing.mjs setup` creates a self-contained local signing certificate in your login keychain):

```sh
# 1. One-time setup: create a pinned local signing identity in macOS Login Keychain
node native/scripts/mac-signing.mjs setup

# 2. Build the signed macOS arm64 application bundle
/bin/bash native/scripts/build-mac.sh

# 3. Run isolated desktop verification checks
node native/scripts/check-isolation.mjs

# 4. Package the verified archive into native/release/<version>/
node native/scripts/archive-mac.mjs
```

See [`native/README.md`](native/README.md) for detailed architecture notes, patch regeneration (`node native/scripts/snapshot.mjs`), and isolated test flags.

---

## License & Acknowledgments

- **License**: Released under the [MIT License](LICENSE).
- **Open-Source Acknowledgments & Third-Party Disclosures**: See [`NOTICE`](NOTICE) for full upstream attribution, original copyright notices, and third-party dependency licenses (including MPL-2.0 disclosure for `@blocknote/*`).
