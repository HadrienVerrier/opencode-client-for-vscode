import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer, get, request, type Server } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brotliCompressSync } from "node:zlib"
import { startAssetServer, type AssetServer } from "../src/extension/assets-server"
import { createBridge } from "../src/extension/bridge"

let root: string
let server: AssetServer
let upstream: Server
let upstreamUrl: string
const seen: { url?: string; origin?: string; authorization?: string }[] = []
const opened: unknown[] = []
const bridge = createBridge({
  snapshot: () => [{ type: "state", folders: ["/w"] }],
  post: async (_surface, name, body) => {
    opened.push({ name, body })
    return { ok: true }
  },
})

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "opencode-vscode-"))
  await writeFile(join(root, "index.html"), "<div id=root>gui</div>")
  await mkdir(join(root, "plugins"), { recursive: true })
  await writeFile(join(root, "app.js"), "console.log(1)")
  await writeFile(join(root, "app_bg.wasm"), "raw")
  await writeFile(join(root, "app_bg.wasm.br"), brotliCompressSync("raw"))

  upstream = createServer((request, response) => {
    seen.push({ url: request.url, origin: request.headers.origin, authorization: request.headers.authorization })
    response.writeHead(200, { "content-type": "application/json" })
    response.end(JSON.stringify({ version: "2.6.4" }))
  })
  // A bare upgrade that echoes: enough to see the proxy hand the socket through both ways.
  upstream.on("upgrade", (incoming, socket) => {
    seen.push({ url: incoming.url, origin: incoming.headers.origin })
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")
    socket.pipe(socket)
  })
  await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", done))
  const address = upstream.address()
  upstreamUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`

  server = await startAssetServer({ root, target: () => ({ url: upstreamUrl }), bridge })
})

afterAll(async () => {
  await server.close()
  upstream.close()
  await rm(root, { recursive: true, force: true })
})

test("serves the GUI under each surface", async () => {
  for (const surface of ["sidebar", "panel"] as const) {
    const response = await fetch(`${server.base(surface)}/?theme=dark`)
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("text/html")
    expect(await response.text()).toContain("gui")
  }
  expect((await fetch(`${server.url}/`)).status).toBe(404)
})

test("serves the brotli copy when there is one", async () => {
  const response = await fetch(`${server.base("sidebar")}/app_bg.wasm`, { headers: { "accept-encoding": "br" } })
  expect(response.headers.get("content-type")).toBe("application/wasm")
  expect(await response.text()).toBe("raw")
  expect((await fetch(`${server.base("sidebar")}/app.js`)).headers.get("content-type")).toContain("text/javascript")
})

test("proxies the API to the server, without the page's origin", async () => {
  const response = await fetch(`${server.base("panel")}/api/info?x=1`, {
    headers: { authorization: "Basic abc", origin: server.url },
  })
  expect(await response.json()).toEqual({ version: "2.6.4" })
  expect(seen.at(-1)).toEqual({ url: "/api/info?x=1", origin: undefined, authorization: "Basic abc" })
})

test("proxies WebSocket upgrades to the server", async () => {
  const echoed = await new Promise<string>((done, fail) => {
    request({
      host: "127.0.0.1",
      port: server.port,
      path: "/sidebar/api/experimental/client-mcp?x=1",
      headers: { connection: "Upgrade", upgrade: "websocket", origin: server.url },
    })
      .on("upgrade", (_response, socket) => {
        socket.once("data", (data) => {
          done(data.toString())
          socket.destroy()
        })
        socket.write("ping")
      })
      .on("error", fail)
      .end()
  })
  expect(echoed).toBe("ping")
  expect(seen.at(-1)).toEqual({ url: "/api/experimental/client-mcp?x=1", origin: undefined })
})

test("answers the plugin's bridge", async () => {
  const first = await fetch(`${server.base("sidebar")}/__vscode/poll?after=0`)
  expect(await first.json()).toEqual({ seq: 1, events: [{ type: "state", folders: ["/w"] }] })

  // A poll with nothing new waits; an event pushed meanwhile answers it.
  const fresh = (await (await fetch(`${server.base("panel")}/__vscode/poll?after=0`)).json()) as { seq: number }
  const pending = fetch(`${server.base("panel")}/__vscode/poll?after=${fresh.seq}`)
  await Bun.sleep(50)
  bridge.push("panel", { type: "theme", theme: "light" })
  expect(await (await pending).json()).toEqual({ seq: fresh.seq + 1, events: [{ type: "theme", theme: "light" }] })

  const posted = await fetch(`${server.base("sidebar")}/__vscode/open`, { method: "POST", body: '{"path":"a.ts"}' })
  expect(await posted.json()).toEqual({ ok: true })
  expect(opened.at(-1)).toEqual({ name: "open", body: { path: "a.ts" } })
})

test("refuses the bridge to other sites and other host names", async () => {
  const cross = await fetch(`${server.base("sidebar")}/__vscode/poll`, { headers: { "sec-fetch-site": "cross-site" } })
  expect(cross.status).toBe(403)
  expect(await rawStatus("/sidebar/", "evil.example:80")).toBe(421)
})

test("refuses to escape the root", async () => {
  expect(await rawStatus(`/sidebar/${"%2e%2e/".repeat(3)}etc/passwd`)).toBe(404)
})

test("binds loopback only", () => {
  expect(server.url.startsWith("http://127.0.0.1:")).toBe(true)
})

/** fetch normalizes dot segments and sets Host itself; a raw request reaches the server as written. */
function rawStatus(path: string, host?: string) {
  return new Promise<number>((done, fail) => {
    get({ host: "127.0.0.1", port: server.port, path, headers: host ? { host } : {} }, (response) => {
      response.resume()
      done(response.statusCode ?? 0)
    }).on("error", fail)
  })
}
