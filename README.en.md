<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo/desket-b1-framed-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo/desket-b1-framed-light.png">
  <img src="docs/assets/logo/desket-b1-framed-light.png" height="72" alt="Desket">
</picture>

[简体中文](README.md) · English

Desktop companion platform for Windows and macOS, supporting multi-character desktop pets, wardrobe switching, solo and group chat, shared collection scenes, device sync, and `.petpkg` resource packages.

[Quick Start](#quick-start) · [Creating Resource Packages](#creating-resource-packages) · [Development](#development) · [Related Repositories](#related-repositories)

</div>

## Quick Start

Running a character requires a Desket resource package (v4 `.petpkg`). To create your own character or collection package, see [Creating Resource Packages](#creating-resource-packages).

1. **Launch Desket**. On Windows, open it from the Start menu (installer) or run `desket.exe` (portable). On macOS, open `Desket.app`. To run from source, see [Development](#development).
2. **Import packages**. Drag `.petpkg` files into the main window, or go to **Packages → Import package**. Review the name, version, and dependency preview, then click **Install**. Character and collection packages can be imported together.
3. **Launch a character**. Open **Characters**, select an installed character, and click **Launch character**. Once on the desktop, drag to reposition and right-click for interactions, wardrobe, and character menus.
4. **Configure online chat (optional)**. Built-in lines and wardrobe switching work offline. For free-form chat, save a model API base URL and key under **Settings → AI chat**, then assign the chat model under **Model settings**. Right-click the character to open quick chat.

Closing the main window keeps Desket available in the system tray (or macOS menu bar) to reopen the window, manage running characters, or quit. See the [User Guide](docs/user-guide.md) (Chinese) for multi-character chat, relationship graphs, and device sync, and [Logging & Troubleshooting](docs/logging.md) (Chinese) for diagnostics.

## Creating Resource Packages

Desket uses the v4 `.petpkg` format for characters, collections (worldbook, shared scenes, relationships, story timelines, and UI themes), asset extensions, and function plugins. The recommended workflow uses Desket's built-in skills together with the `runtime package` CLI (invoked directly by an AI agent or wrapped via MCP), while manual authoring via the Character Editor or CLI is also supported.

### Using Built-in Skills and Runtime CLI / MCP (Recommended)

Desket ships a set of authoring skills under `docs/package-skills/` alongside the offline `runtime package` CLI. Every `runtime package` command accepts explicit `--option=value` flags and returns structured JSON, making it suitable for direct AI agent tool calls or MCP server wrappers.

1. **Get the authoring entry point**. In Desket, open **Packages → Create package** and click **Copy AI authoring prompt**, or run the command below from the installation directory:

   ```sh
   # macOS / Linux
   ./runtime package guide

   # Windows (PowerShell)
   .\runtime.exe package guide
   ```

   This prints the local `desket-guide` skill path, the `runtime package` command prefix as a JSON argument array, and a ready-to-use initial prompt.
2. **Run with an AI agent**. Paste the prompt into an AI assistant with local file access and command execution (or MCP tool integration), and provide your source assets (artwork, scripts/dialogue, project directories, or existing `.petpkg` files). You can also register the skill directories under `docs/package-skills/` directly in your agent client.
3. **Generate and verify packages**. Following `desket-guide`, the agent loads the required domain skills to build editable projects and runs `runtime package` subcommands (`init-character`, `init-collection`, `unpack`, `check`, `check-pair`, `pack`, `verify`) to validate and build the archives.
4. **Import and review**. Drag the verified `.petpkg` files into Desket, install them, and verify anchors, layers, and dialogue in the app.

Built-in skills:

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

Packages can also be authored without an AI assistant:

- **Character Editor**: Open **Packages → Create package**, launch the character editor, create a character with a stable ID, import a transparent standing PNG, set foot and speech-bubble anchors, configure outfit/expression layers and persona, save the editable project, and export `.petpkg`.
- **Project files and CLI**: Author `project.json` and `payload/` directly according to the [Pack Format Specification](docs/character-pack-format.md) and [Editable Examples](docs/package-examples/README.md), then validate and pack via `runtime package` (in a source workspace, run `bun tools/build-host.cts` first and invoke `bun tools/manage-packages.cts` with the same subcommands):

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

## Development

Prerequisites: Git LFS, Go 1.27.3+, Bun 1.4.4, and the platform WebView (WebView2 Runtime on Windows, WKWebView on macOS). Full test suites also require Node.js 24.

```sh
git clone https://github.com/Time-Inside-Studio/desket.git
cd desket
git lfs pull
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

Once **My space** loads, import a test package to verify behavior. Development profile data is stored under `output/platform-dev-data-mygo-v5`. React UI and style edits reload in dev mode; changes to Go or Bun runtime code require restarting `bun run dev`.

Run checks before committing:

```sh
bun run check
```

See the [Contributing Guide](docs/contributing/README.md) and [Release Guide](docs/contributing/release.md) (Chinese) for architecture, tests, and packaging.

## Related Repositories

| Repository | Description |
| --- | --- |
| [desket-core](https://github.com/Time-Inside-Studio/desket-core) | Shared TypeScript core library (role runtime, dialogue, memory, presentation protocol) |
| [desket-pocket-apple](https://github.com/Time-Inside-Studio/desket-pocket-apple) | Apple client (iPhone / iPad) |
| [desket-pocket-android](https://github.com/Time-Inside-Studio/desket-pocket-android) | Android client |
