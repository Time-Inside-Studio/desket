<div align="center">

<img src="docs/assets/logo/desket-b1-framed-bg-light.png" height="80" alt="Desket">

Desktop pets fused with deep roleplay (RP) for Windows and macOS, with effortless fan-made character packs, seamless multi-device sync, and native low-overhead performance

[简体中文](README.md) · **English**

[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-1D1815?style=flat-square)](#download)
[![Stack](https://img.shields.io/badge/stack-Go%20%C2%B7%20Bun%20%C2%B7%20React-4A423C?style=flat-square)](#architecture-and-engineering)
[![Package](https://img.shields.io/badge/package-.petpkg%20v4-766D66?style=flat-square)](#creating-resource-packages)
[![License](https://img.shields.io/badge/license-MITNC--1.0-1D1815?style=flat-square)](LICENSE)

[Experience](#experience) · [Architecture and Engineering](#architecture-and-engineering) · [Download](#download) · [Quick Start](#quick-start) · [Creating Resource Packages](#creating-resource-packages) · [Build from Source](#build-from-source)

</div>

## Experience

Designed for everyday companions and fan creators, with no coding background required:

- **Desktop pets fused with deep roleplay (RP)**: More than a passive desktop widget, and more than a plain chat window. Run multiple characters on your desktop with free dragging, edge-peeking, always-on-top controls, click-through, focus mode, and a visual wardrobe with hold-to-compare. Built-in lines and interactions work completely offline; connect an AI chat service to unlock long-term memory, memory journals, worldbooks, story timelines, proactive care, 2–4 character desktop/text/stage group chats, and external bot connections.
- **Low-barrier fan-made character packages**: Bring your favorite characters to desktop and mobile without writing code. Use the built-in visual Character Editor, or copy a single authoring prompt into an AI agent. Paired with Desket's built-in authoring skills and CLI, it scaffolds, validates, and packs artwork, lore, and timelines into `.petpkg` archives.
- **Seamless cross-device sync**: Pair with Desket Pocket on Android and Apple devices via a pairing code to sync packages, chats, long-term memories, preferences, and outfits peer-to-peer over LAN or private networks. Pick up any conversation on another device with no public cloud relay.

## Architecture and Engineering

For developers interested in performance, system architecture, and extensibility:

- **Low resource footprint with native hosts**: Instead of shipping a full Electron + Chromium runtime, the desktop app pairs a **Go native host and pet renderer (MyGo)** with the **system WebView (WebView2 on Windows, WKWebView on macOS)** and a **lightweight Bun runtime process**, keeping memory and bundle overhead modest compared to pure Electron apps. Companion mobile clients are fully native as well (Kotlin + Jetpack Compose on Android, SwiftUI on Apple).
- **Unified Core architecture & extensibility**: Desktop and mobile share one platform-agnostic TypeScript engine ([`@desket/core`](https://github.com/Time-Inside-Studio/desket-core), consumed as a verified source snapshot on desktop and an embedded script on mobile). Host Protocol v1, Platform Adapter ports, and Presentation IR / Plan unify instance lifecycle, care state, dialogue orchestration, memory recall, and worldbooks across platforms. The open `.petpkg` v4 format (characters, collections, extensions, plugin SDK), Ed25519 publisher signing, and structured-JSON `runtime package` CLI + Agent Skills make tooling and MCP integration straightforward.

## Download

Get prebuilt desktop packages from [GitHub Releases](https://github.com/Time-Inside-Studio/desket/releases), or package directly from source following [Build from Source](#build-from-source).

| Platform | Packages | Notes |
| --- | --- | --- |
| Windows 10 / 11 | Installer (`DesketSetup.exe`) or portable `.zip`, for x64 and ARM64 | Requires WebView2 Runtime. The installer registers Start menu shortcuts, `.petpkg` file associations, and File Explorer thumbnails. |
| macOS | App bundle (`Desket.app`) or disk image (`.dmg`), for Apple Silicon and Intel | Uses system WKWebView. Drag to Applications to run. |

**Windows installer and portable builds**

The installer defaults to `%LOCALAPPDATA%\Programs\Desket` and stores user profiles under `Desket/profile-v5` in the system app-data directory (preserved by default when uninstalling). For portable builds, extract and launch `desket.exe`.

**macOS first launch and Accessibility**

Unnotarized builds may be blocked by Gatekeeper on first launch; choose **Open Anyway** under **System Settings → Privacy & Security**. To automatically unpin desktop characters while capturing screenshots with supported tools, grant Desket Accessibility access and restart the app.

**Tray and background behavior**

Closing the main window keeps Desket running in the Windows system tray or macOS menu bar, where you can reopen the window, control active characters, toggle desktop do-not-disturb, or quit.

## Quick Start

Running a character requires a Desket resource package (v4 `.petpkg`). To author your own character or collection package, see [Creating Resource Packages](#creating-resource-packages).

1. **Launch Desket**: Open from the Start menu (Windows installer), run `desket.exe` (Windows portable), or open `Desket.app` on macOS. To run from source, see [Build from Source](#build-from-source).
2. **Import packages**: Drag `.petpkg` files into the main window, or open **Packages → Import package**. Review the name, version, publisher signature, and dependencies, then confirm installation. Character and collection packages can be imported together.
3. **Launch a character**: Open **Characters**, select an installed character, and click **Launch character**. Drag to reposition on the desktop and right-click for interactions, wardrobe, and character menus.
4. **Configure online chat (optional)**: Local lines and wardrobe switching work offline. For free-form chat, open **Settings → Chat & Intelligence → AI chat service**, save your service URL and API key, assign a chat model, then right-click the character to open quick chat.

See the [User Guide](docs/user-guide.md) (Chinese) for multi-character chat, relationship graphs, and device sync, and [Logging & Troubleshooting](docs/logging.md) (Chinese) for diagnostics.

## Creating Resource Packages

Desket uses the v4 `.petpkg` format for characters, collections (worldbook, shared scenes, relationships, story timelines, and UI themes), asset extensions, and function plugins. The recommended workflow combines Desket's built-in skills with the `runtime package` CLI (invoked directly by an AI agent or wrapped via MCP), while manual authoring via the Character Editor or CLI is also supported.

### Using Built-in Skills and Runtime CLI / MCP (Recommended)

Desket ships offline authoring skills under `docs/package-skills/` alongside the `runtime package` CLI. Every subcommand accepts explicit `--option=value` flags and outputs structured JSON, making it easy to invoke from AI coding assistants or MCP servers.

1. **Get the authoring entry point**: In Desket, open **Packages → Create package** and click **Copy AI authoring prompt**, or run the command below from the installation directory:

   ```sh
   # macOS / Linux
   ./runtime package guide

   # Windows (PowerShell)
   .\runtime.exe package guide
   ```

   This prints the local `desket-guide` skill path, the `runtime package` command prefix as a JSON argument array, and a ready-to-use starting prompt.
2. **Run with an AI agent**: Paste the prompt into an AI assistant with local file and command (or MCP) access, and describe your source assets (artwork, scripts, project directories, or existing `.petpkg` files). You can also register the skill directories under `docs/package-skills/` directly in your agent client.
3. **Generate and verify packages**: Following `desket-guide`, the agent loads domain skills to assemble editable projects and invokes `runtime package` (`init-character`, `init-collection`, `unpack`, `check`, `check-pair`, `pack`, `verify`) to validate and pack archives.
4. **Import and review**: Drag verified `.petpkg` files into Desket, install them, and verify anchors, layers, and dialogue in the app.

| Skill | Purpose | Path |
| --- | --- | --- |
| `desket-guide` | Interactive entry workflow for character cards, worldbooks, timelines, and package updates | [SKILL.md](docs/package-skills/desket-guide/SKILL.md) |
| `desket-pack` | Authoring, checking, packing, and verifying character, collection, and extension packages | [SKILL.md](docs/package-skills/desket-pack/SKILL.md) |
| `desket-story-extract` | Extracting traceable character and event evidence from source scripts, CSVs, or reference texts | [SKILL.md](docs/package-skills/desket-story-extract/SKILL.md) |
| `desket-character-card` | Authoring character profiles, personas, local interactions, and staged story states | [SKILL.md](docs/package-skills/desket-character-card/SKILL.md) |
| `desket-worldbook` | Authoring shared collection worldbooks and timeline-gated lore entries | [SKILL.md](docs/package-skills/desket-worldbook/SKILL.md) |
| `desket-timeline` | Structuring main routes, branches, nodes, and character knowledge boundaries | [SKILL.md](docs/package-skills/desket-timeline/SKILL.md) |
| `desket-story-review` | Auditing cross-package references, spoiler isolation, route consistency, and character fidelity | [SKILL.md](docs/package-skills/desket-story-review/SKILL.md) |

### Manual Authoring (Character Editor and CLI)

- **Character Editor**: Open **Packages → Create package**, launch the Character Editor, create a character with a stable ID, import a transparent standing PNG, set foot and speech-bubble anchors, configure outfit/expression layers and persona, save the editable project, and export `.petpkg`.
- **Project files and CLI**: Author `project.json` and `payload/` following the [Pack Format Specification](docs/character-pack-format.md) and [Editable Examples](docs/package-examples/README.md), then validate and pack via `runtime package` (in a source workspace, run `bun tools/build-host.cts` first and invoke `bun tools/manage-packages.cts` with the same subcommands):

  ```sh
  # List all subcommands and options
  ./runtime package help

  # Initialize a character or collection project
  ./runtime package init-character --directory=<char-dir> --id=<char-id> --name=<name> --image=<standing.png> --collection=<collection-id>
  ./runtime package init-collection --directory=<col-dir> --id=<collection-id> --name=<name> --members=<char-id-1>,<char-id-2>

  # Validate single project, cross-check character/collection pair, pack, and verify archive
  ./runtime package check --project=<project>/project.json
  ./runtime package check-pair --character=<char-dir>/project.json --collection=<col-dir>/project.json
  ./runtime package pack --project=<project>/project.json --output=<out>.petpkg
  ./runtime package verify --archive=<out>.petpkg
  ```

References (Chinese): [Package Management](docs/package-management.md) · [Pack Format](docs/character-pack-format.md) · [Authoring Reference](docs/package-skills/desket-pack/references/authoring.md) · [Editable Examples](docs/package-examples/README.md) · [Plugin SDK](docs/package-plugin-sdk.md).

## Build from Source

Requires Git LFS, Go 1.27.3+, Bun 1.4.4, and the platform WebView (WebView2 Runtime on Windows, WKWebView on macOS). Full test suites also require Node.js 24.

```sh
git clone https://github.com/Time-Inside-Studio/desket.git
cd desket
git lfs pull
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

Once **My space** opens, import a test package to verify behavior. Development profile data is stored under `output/platform-dev-data-mygo-v5`. React UI and style edits reload in dev mode; changes to Go or Bun runtime code require restarting `bun run dev`.

| Task | Command | Notes |
| --- | --- | --- |
| Pre-commit checks | `bun run check` | Runs core snapshot verification, strict TypeScript checks, and Oxlint |
| Windows release build | `bun run build:mygo:release` | Requires Rust MSVC toolchain and Visual Studio C++ Build Tools; outputs to `dist/mygo-release/` |
| macOS disk image | `bun run build:mygo:dmg` | Requires `uv` (`uvx`) on macOS; produces both `Desket.app` and `.dmg` |

See the [Contributing Guide](docs/contributing/README.md) and [Release Guide](docs/contributing/release.md) (Chinese) for architecture, testing, and packaging details.

## Related Repositories

| Repository | Description |
| --- | --- |
| [desket-core](https://github.com/Time-Inside-Studio/desket-core) | Shared TypeScript core library (role runtime, dialogue, memory, and presentation protocol) |
| [desket-pocket-android](https://github.com/Time-Inside-Studio/desket-pocket-android) | Native Android client for Desket Pocket |
| [desket-pocket-apple](https://github.com/Time-Inside-Studio/desket-pocket-apple) | Native Apple client for Desket Pocket (iPhone / iPad) |

## Support

Starring the repository is the easiest way to support the project. For diagnostics and privacy-safe report exports, see [Logging & Troubleshooting](docs/logging.md) (Chinese); report bugs and feature requests on [GitHub Issues](https://github.com/Time-Inside-Studio/desket/issues).

## License

The project’s own code is licensed under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE). Third-party components and resources are governed by their respective licenses.
