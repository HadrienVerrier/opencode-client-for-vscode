import { cp, mkdir, rm } from "node:fs/promises"
import { join } from "node:path"

/**
 * Builds the VSIX from this repository alone: the extension embeds OpenCode's Rune web GUI, so the script
 * fetches upstream at one pinned commit, adds the VS Code plugin as a built-in (Rune compiles plugins into its
 * Wasm), builds the web GUI and packages `packages/vscode` around it. Everything it writes lives under `.build/`.
 *
 * The web build needs Rust, the `wasm32-unknown-unknown` target, `wasm-bindgen-cli` and PowerShell. With
 * `cargo` and `pwsh` on PATH it runs natively (CI); otherwise it runs in Docker (`script/rune-web.Dockerfile`).
 * `RUNE_WEB_DIR=<dir>` skips it and packages a web build made earlier.
 */
const REPO = "anomalyco/opencode"
// Renovate bumps this line: the tag is what it tracks, the commit is what the build downloads.
const REF = "a448ad5c1c124f63b3395a2099a9f19269282247" // v2.6.4

const root = join(import.meta.dir, "..")
const build = join(root, ".build")
const upstream = join(build, "upstream")
const work = join(build, "work")
const desktop = join(work, "packages/desktop")
const web = join(build, "web")

if (!(await Bun.file(join(upstream, "package.json")).exists())) {
  const tarball = join(build, "opencode.tar.gz")
  if (!(await Bun.file(tarball).exists())) {
    console.log(`opencode-vscode: downloading ${REPO}@${REF.slice(0, 7)}`)
    await mkdir(build, { recursive: true })
    const response = await fetch(`https://github.com/${REPO}/archive/${REF}.tar.gz`)
    if (!response.ok) throw new Error(`OpenCode: cannot download ${REPO}@${REF}: HTTP ${response.status}`)
    await Bun.write(tarball, response)
  }
  console.log("opencode-vscode: extracting upstream")
  await mkdir(upstream, { recursive: true })
  await Bun.$`tar -xzf ${tarball} -C ${upstream} --strip-components=1`.quiet()
}

// Every build starts from a pristine copy, so a plugin removed here never lingers in the GUI.
await rm(work, { recursive: true, force: true })
await cp(upstream, work, { recursive: true })
await cp(join(root, "packages/vscode/rune-plugin"), join(desktop, "plugins/vscode"), { recursive: true })
await cp(join(root, "packages/vscode"), join(work, "packages/vscode"), {
  recursive: true,
  filter: (source) => !/(\/node_modules|\/dist)(\/|$)|\.vsix$/.test(source),
})

const prebuilt = process.env.RUNE_WEB_DIR
if (!prebuilt) {
  await rm(web, { recursive: true, force: true })
  const native = Bun.which("cargo") && Bun.which("pwsh")
  console.log(`opencode-vscode: building the Rune web GUI (${native ? "native" : "docker"})`)
  // The target directory outlives `work`, which is recreated on every build: cargo stays incremental.
  const target = join(build, "cargo-target")
  const lock = await Bun.file(join(desktop, "Cargo.lock")).text()
  const bindgen = /name = "wasm-bindgen"\nversion = "([^"]+)"/.exec(lock)?.[1]
  if (!bindgen) throw new Error("OpenCode: Cargo.lock pins no wasm-bindgen version")
  if (native) {
    // `web.ps1` refuses any wasm-bindgen but the one Cargo.lock pins; CI installs it, a workstation is told which.
    const installed = Bun.which("wasm-bindgen") ? (await Bun.$`wasm-bindgen --version`.text()).trim() : ""
    if (installed !== `wasm-bindgen ${bindgen}`) {
      if (!process.env.CI) throw new Error(`OpenCode: run \`cargo install wasm-bindgen-cli --version ${bindgen} --locked\``)
      await Bun.$`cargo install wasm-bindgen-cli --version ${bindgen} --locked --force`.cwd(desktop)
    }
    await Bun.$`pwsh scripts/web.ps1 -NoServe -Out ${web}`.cwd(desktop).env({
      ...process.env,
      CARGO_TARGET_DIR: target,
      CARGO_INCREMENTAL: "0",
    })
  } else {
    const image = `opencode-vscode-rune-web:${bindgen}`
    await Bun.$`docker build -q --build-arg BINDGEN=${bindgen} -t ${image} -f ${join(root, "script/rune-web.Dockerfile")} ${join(root, "script")}`
    for (const dir of ["cargo-registry", "cargo-git", "cargo-target", "web"])
      await mkdir(join(build, dir), { recursive: true })
    const uid = `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`
    const mounts = [
      [join(build, "cargo-registry"), "/usr/local/cargo/registry"],
      [join(build, "cargo-git"), "/usr/local/cargo/git"],
      [target, "/target"],
      [work, "/src"],
      [web, "/out"],
    ].flatMap(([from, to]) => ["-v", `${from}:${to}`])
    const env = ["HOME=/tmp", "CARGO_INCREMENTAL=0", "CARGO_TARGET_DIR=/target"].flatMap((pair) => ["-e", pair])
    await Bun.$`docker run --rm -u ${uid} ${env} ${mounts} -w /src/packages/desktop ${image} pwsh scripts/web.ps1 -NoServe -Out /out/web`
    // `web.ps1` swaps its output into place; the mount itself must stay, so it builds one level down.
    await Bun.$`cp -a ${join(web, "web")}/. ${web}/ && rm -rf ${join(web, "web")}`
  }
}
const gui = prebuilt ?? web
// The plugin is compiled into the Wasm: its pack missing means the GUI was built without it.
if (!(await Bun.file(join(gui, "plugins/vscode.psbcpack")).exists())) {
  throw new Error(`OpenCode: ${gui} has no VS Code plugin (plugins/vscode.psbcpack)`)
}
await cp(gui, join(work, "packages/vscode/dist/host"), { recursive: true })

console.log("opencode-vscode: installing")
await Bun.$`bun install --ignore-scripts`.cwd(work)
console.log("opencode-vscode: building")
await Bun.$`bun run build`.cwd(join(work, "packages/vscode"))
await Bun.$`bun x @vscode/vsce package --no-dependencies`.cwd(join(work, "packages/vscode"))
await Bun.$`cp ${join(work, "packages/vscode")}/*.vsix ${root}`.quiet()
console.log("opencode-vscode: packaged into the repository root")
