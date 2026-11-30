# Tools status

This directory contains three kinds of scripts.

## Maintained entry points

- `dev-run.cts` dispatches development, test, check, build, portable packaging and platform smoke commands
- `build-electron.cts`, `build-frontend.cts` and `check-syntax.cts` build and check the application
- `package-privacy.cts`, `verify_package.cts`, `package-portable.cts`, `package-source.cts` and `verify-private-zip.cts` enforce package contracts
- `manage-packages.cts` handles package checks, packing, verification, delivery and SDK tests
- `verify-character-pack.cts`, `verify-character-library.cts`, `verify-platform-*.cts` and the `verify:*` entries in `package.json` cover current platform and resource checks

Use the corresponding `bun run` script from `package.json` when one exists. Direct `bun tools/*.cts` calls are for tools that require explicit paths or fixtures.

## Compatibility tools

The following scripts still support current source or package contracts while their implementation catches up with the current renderer layout.

- `verify_ui.cts`, `verify_scene.cts`, `verify_layered.cts`, `verify_expressions.cts`, `verify_workshop.cts` and `verify_floating_controls.cts` still load source HTML directly in isolated Electron windows
- `legacy-workshop.cts` is retained for old authoring and migration fixtures

These tools are compatibility work. New checks should use `rendererPage()` and the built `dist` entries.

## Scope

The public tool set covers maintained build, packaging, verification and compatibility entry points. Local acceptance records and source-specific preparation scripts remain outside this repository.
