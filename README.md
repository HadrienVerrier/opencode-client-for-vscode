# OpenCode for VS Code

Unofficial VS Code extension for [OpenCode](https://opencode.ai): the whole OpenCode GUI in your
sidebar, connected to your own OpenCode server. Editor selections become attachments, file links open
at the right line, and chats run in your workspace.

Not affiliated with OpenCode or with Microsoft.

> This repository holds **only the extension**. The GUI it embeds is OpenCode's own Rune web app: the
> build fetches upstream [`anomalyco/opencode`](https://github.com/anomalyco/opencode) at one pinned
> commit, adds the extension's GUI plugin to its built-in plugins, builds the web GUI, then packages
> `packages/vscode` around it. Upstream code is not patched. See [Building](#building).

## Install

- **Marketplace**: search for `OpenCode (Unofficial)`, or run
  `code --install-extension StudioVisioneo.opencode-client-for-vs-code`.
- **VSIX**: download it from the [releases](https://github.com/HadrienVerrier/opencode-client-for-vscode/releases)
  and run `code --install-extension opencode-client-for-vs-code-<version>.vsix`.
- **Open VSX** (VSCodium): `ovsx` package id `StudioVisioneo/opencode-client-for-vs-code`, when published there.

With no server URL configured, the extension starts `opencode serve` in the window's folder with a
random per-process password and stops it when the window closes. It can also connect to a remote
server: `OpenCode: Configure Server`, or the gear in the view title bar to switch between servers and
sign out.

Read [packages/vscode/README.md](packages/vscode/README.md) for the full feature list, settings and
troubleshooting.

## Building

Requires [Bun](https://bun.sh) 1.4.4, Node 20+, and either Docker or the Rust toolchain below.

```sh
bun script/build.ts
```

The script downloads the pinned upstream commit, copies `packages/vscode/rune-plugin` into
`packages/desktop/plugins/vscode`, builds the Rune web GUI with upstream's `scripts/web.ps1`, copies
`packages/vscode` into the tree, installs the monorepo, builds the extension host, and leaves
`opencode-client-for-vs-code-<version>.vsix` at the repository root. Everything happens under `.build/`;
nothing outside it is modified.

The Rune web GUI is Rust compiled to Wasm, and Rune compiles its plugins into that Wasm: any change to the
plugin rebuilds it. The build runs natively when `cargo` and `pwsh` are on `PATH` (the Rust channel upstream's
`rust-toolchain.toml` pins, the `wasm32-unknown-unknown` target, and the `wasm-bindgen-cli` version its
`Cargo.lock` pins). Otherwise it runs in Docker with `script/rune-web.Dockerfile`. A cold build takes about
20 minutes; cargo's target directory stays in `.build/cargo-target`, so later builds are incremental.
`RUNE_WEB_DIR=<dir>` packages a web build made earlier instead.

## Layout

| Path                        | What it is                                                    |
| --------------------------- | ------------------------------------------------------------- |
| `packages/vscode`           | The extension: extension host, asset server and bridge, tests  |
| `packages/vscode/rune-plugin` | The GUI plugin, built into the Rune web GUI as `vscode`      |
| `script/build.ts`           | Fetches upstream, builds the web GUI with the plugin, the VSIX  |
| `script/rune-web.Dockerfile`| The Rust/Wasm toolchain, for machines without one              |
| `renovate.json`             | Keeps the OpenCode pin and the actions up to date               |
| `.github/workflows`         | Typecheck, tests, build, Marketplace publish on a tag           |

## Keeping up with OpenCode

The GUI is pinned to one upstream release in `script/build.ts` (`const REF = "…" // v2.x.y`). Renovate
opens a pull request when a new `vX.Y.Z` tag appears; the GitHub Actions versions are updated the same
way.

A bump is not a dependency bump: it changes the GUI the extension embeds. Build the VSIX from the
branch and try it. The plugin targets the contract in upstream's
`packages/desktop/crates/opencode-plugin-spec` (`docs/api.md`): check what changed there.

## Releasing

```sh
git tag 0.1.1 && git push --tags
```

The workflow builds the VSIX, attaches it to a GitHub release, and publishes it to the Marketplace.
Tags are plain semver (`0.1.1`); `v0.1.1` is accepted too, and the tag must match the version in
`packages/vscode/package.json`.

Publishing uses Marketplace **trusted publishing**, not a personal access token: the publisher
(`StudioVisioneo` → Trusted Publishing) trusts this repository and this workflow file, and the job
authenticates with `vsce publish --oidc` plus its `id-token: write` permission. There is no secret to
store, and there is nothing to rotate; renaming `.github/workflows/vscode.yml` means updating the
trusted workflow in the publisher settings.

A PAT still works for a manual publish from a workstation:
`bun x @vscode/vsce publish -p <token>`.

## AI-assisted development

This extension was developed with heavy AI assistance: the OpenCode coding agent itself wrote most of
the implementation, tests and documentation, under human direction and review. Every change was built,
type-checked, tested and installed from the packaged VSIX before it landed.

Read the source before trusting it with a password or with unattended commands. Treat it as an early,
fast-moving project rather than a vetted one.

## License

MIT. The extension code is Copyright (c) 2026 Hadrien; the OpenCode source it builds on is
Copyright (c) 2025 opencode and is redistributed under the same license. See [LICENSE](LICENSE).
