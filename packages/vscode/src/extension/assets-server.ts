import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http"
import { request as httpsRequest } from "node:https"
import { readFile, stat } from "node:fs/promises"
import { connect as netConnect, type Socket } from "node:net"
import { connect as tlsConnect } from "node:tls"
import { extname, join, normalize, resolve, sep } from "node:path"

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".dic": "text/plain; charset=utf-8",
  ".aff": "text/plain; charset=utf-8",
  ".psbcpack": "application/octet-stream",
}

/** The GUI surfaces, each mounted under its own path so the bridge knows which one is asking. */
export const SURFACES = ["sidebar", "panel"] as const
export type Surface = (typeof SURFACES)[number]

/** Where the proxy sends the OpenCode API. Read on every request: switching server needs no restart. */
export type ProxyTarget = { readonly url: string }

/** What the GUI's VS Code plugin exchanges with the extension through `/<surface>/__vscode/*`. */
export type Bridge = {
  /** Long-poll: events after `after`, waiting up to `wait` ms for one when there is none yet. */
  poll(surface: Surface, after: number, wait: number): Promise<{ seq: number; events: unknown[] }>
  /** A message the plugin posts (`open`, ...); the answer is sent back as JSON. */
  post(surface: Surface, name: string, body: unknown): Promise<unknown>
}

export type AssetServer = {
  readonly url: string
  readonly port: number
  /** The GUI's address for a surface; the OpenCode API and the bridge live under it. */
  base(surface: Surface): string
  close(): Promise<void>
}

/**
 * One loopback origin for the GUI: it serves the built Rune web app under `/<surface>/`, answers the plugin's
 * bridge under `/<surface>/__vscode/`, and forwards every other path to the OpenCode server. The page, its API
 * and the bridge are then same-origin, so the server needs no CORS entry for the webview and the plugin
 * finds the bridge at the server address the GUI already knows.
 */
export async function startAssetServer(input: {
  root: string
  port?: number
  host?: string
  target: () => ProxyTarget | undefined
  bridge: Bridge
}): Promise<AssetServer> {
  const root = resolve(input.root)
  const host = input.host ?? "127.0.0.1"
  let port = 0
  const server = createServer((request, response) => {
    void handle({ root, host, port, target: input.target, bridge: input.bridge }, request, response).catch((cause) => {
      if (!response.headersSent) send(response, 500, "text/plain", String(cause))
      else response.destroy()
    })
  })

  // The GUI opens WebSockets on the API too (client MCP, terminals): their upgrade goes to the server as is.
  server.on("upgrade", (request: IncomingMessage, socket: Socket, head: Buffer) =>
    upgrade({ host, port, target: input.target }, request, socket, head),
  )

  port = await listen(server, host, input.port ?? 0).catch((cause: NodeJS.ErrnoException) => {
    // A remembered port can be taken by another process; any free port keeps the GUI working, only
    // the browser storage of that origin is lost.
    if (cause.code === "EADDRINUSE" && (input.port ?? 0) !== 0) return listen(server, host, 0)
    throw cause
  })

  const url = `http://${host}:${port}`
  return {
    url,
    port,
    base: (surface) => `${url}/${surface}`,
    close: () =>
      new Promise((done, fail) => {
        server.closeAllConnections()
        server.close((error) => (error ? fail(error) : done()))
      }),
  }
}

function listen(server: ReturnType<typeof createServer>, host: string, port: number) {
  return new Promise<number>((done, fail) => {
    server.once("error", fail)
    server.listen(port, host, () => {
      server.off("error", fail)
      const address = server.address()
      if (!address || typeof address === "string") return fail(new Error("asset server has no port"))
      done(address.port)
    })
  })
}

type Context = {
  root: string
  host: string
  port: number
  target: () => ProxyTarget | undefined
  bridge: Bridge
}

async function handle(context: Context, request: IncomingMessage, response: ServerResponse) {
  // A page on another site can resolve a hostname to 127.0.0.1 (DNS rebinding); only this exact origin is served.
  if (request.headers.host !== `${context.host}:${context.port}`) return send(response, 421, "text/plain", "wrong host")

  const raw = request.url ?? "/"
  const query = raw.includes("?") ? raw.slice(raw.indexOf("?")) : ""
  const decoded = (() => {
    try {
      return decodeURIComponent(raw.split(/[?#]/)[0] || "/")
    } catch {
      return undefined
    }
  })()
  if (decoded === undefined || !decoded.startsWith("/")) return send(response, 404, "text/plain", "not found")

  const [, mount = "", ...parts] = decoded.split("/")
  const surface = SURFACES.find((item) => item === mount)
  if (!surface) return send(response, 404, "text/plain", "not found")
  const rest = `/${parts.join("/")}`

  if (rest.startsWith("/__vscode/")) return bridge(context, surface, rest.slice("/__vscode/".length), query, request, response)

  const method = request.method ?? "GET"
  if (method === "GET" || method === "HEAD") {
    const served = await serveFile(context.root, rest === "/" ? "/index.html" : rest, request, response)
    if (served) return
  }

  const target = context.target()
  if (!target) return send(response, 503, "text/plain", "no OpenCode server configured")
  // Keep the original encoding: the server decodes the path itself.
  const encodedRest = raw.split("?")[0]!.slice(`/${surface}`.length) || "/"
  return proxy(target, `${encodedRest}${query}`, request, response)
}

async function bridge(
  context: Context,
  surface: Surface,
  name: string,
  query: string,
  request: IncomingMessage,
  response: ServerResponse,
) {
  // The plugin's fetch runs in the GUI page: same-origin. Anything else (another site, a no-cors form) is refused.
  const site = request.headers["sec-fetch-site"]
  if (site !== undefined && site !== "same-origin") return send(response, 403, "text/plain", "forbidden")

  if (name === "poll" && request.method === "GET") {
    const params = new URLSearchParams(query)
    const after = Number(params.get("after") ?? 0)
    const result = await context.bridge.poll(surface, Number.isFinite(after) ? after : 0, 25_000)
    return send(response, 200, MIME[".json"]!, JSON.stringify(result))
  }

  if (request.method !== "POST") return send(response, 405, "text/plain", "method not allowed")
  const body = await readBody(request, 1 << 20).catch(() => undefined)
  if (body === undefined) return send(response, 400, "text/plain", "bad body")
  const parsed = (() => {
    try {
      return body.length ? JSON.parse(body.toString("utf8")) : {}
    } catch {
      return undefined
    }
  })()
  if (parsed === undefined) return send(response, 400, "text/plain", "bad json")
  const answer = await context.bridge.post(surface, name, parsed)
  return send(response, 200, MIME[".json"]!, JSON.stringify(answer ?? {}))
}

function readBody(request: IncomingMessage, limit: number) {
  return new Promise<Buffer>((done, fail) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        fail(new Error("body too large"))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on("end", () => done(Buffer.concat(chunks)))
    request.on("error", fail)
  })
}

/** Serves a built file when one exists at `path`; false lets the request fall through to the API. */
async function serveFile(root: string, path: string, request: IncomingMessage, response: ServerResponse) {
  const file = normalize(join(root, path))
  if (file !== root && !file.startsWith(root + sep)) {
    send(response, 404, "text/plain", "not found")
    return true
  }
  const info = await stat(file).catch(() => undefined)
  if (!info?.isFile()) return false

  const type = path.endsWith(".svg.body") ? MIME[".svg"]! : (MIME[extname(file)] ?? "application/octet-stream")
  // The build ships `<file>.br` next to large assets; the webview's Chromium always accepts brotli.
  const brotli = /\bbr\b/.test(String(request.headers["accept-encoding"] ?? ""))
  const compressed = brotli ? await readFile(`${file}.br`).catch(() => undefined) : undefined
  const body = compressed ?? (await readFile(file))
  response.writeHead(200, {
    "content-type": type,
    "content-length": body.length,
    ...(compressed && { "content-encoding": "br", vary: "accept-encoding" }),
    "cache-control": file.endsWith(".html") || file.endsWith("boot.js") ? "no-store" : "no-cache",
    "x-content-type-options": "nosniff",
  })
  response.end(request.method === "HEAD" ? undefined : body)
  return true
}

/** Forwards a request to the OpenCode server as is, streaming both ways (event streams stay open). */
function proxy(target: ProxyTarget, path: string, request: IncomingMessage, response: ServerResponse) {
  const base = new URL(target.url)
  const url = new URL(`${base.pathname.replace(/\/+$/, "")}${path}`, base)
  const headers = { ...request.headers, host: url.host }
  // Same-origin for the page, cross-origin for the server: it would judge the request by an origin it never served.
  delete headers.origin
  delete headers.referer
  delete headers["sec-fetch-site"]

  return new Promise<void>((done) => {
    const forward = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      { method: request.method, headers },
      (upstream) => {
        response.writeHead(upstream.statusCode ?? 502, upstream.headers)
        upstream.pipe(response)
        upstream.on("end", done)
        upstream.on("error", () => {
          response.destroy()
          done()
        })
      },
    )
    forward.on("error", (cause) => {
      if (!response.headersSent) send(response, 502, "text/plain", `OpenCode server unreachable: ${cause.message}`)
      else response.destroy()
      done()
    })
    response.on("close", () => forward.destroy())
    request.pipe(forward)
  })
}

function upgrade(
  context: Pick<Context, "host" | "port" | "target">,
  request: IncomingMessage,
  socket: Socket,
  head: Buffer,
) {
  const target = context.target()
  const raw = request.url ?? "/"
  const surface = SURFACES.find((item) => raw.startsWith(`/${item}/`))
  if (request.headers.host !== `${context.host}:${context.port}` || !surface || !target) return socket.destroy()

  const base = new URL(target.url)
  const url = new URL(`${base.pathname.replace(/\/+$/, "")}${raw.slice(`/${surface}`.length)}`, base)
  const secure = url.protocol === "https:"
  const port = Number(url.port || (secure ? 443 : 80))
  const upstream = secure
    ? tlsConnect({ host: url.hostname, port, servername: url.hostname })
    : netConnect({ host: url.hostname, port })
  const headers = { ...request.headers, host: url.host }
  delete headers.origin

  upstream.once(secure ? "secureConnect" : "connect", () => {
    const lines = Object.entries(headers).flatMap(([name, value]) =>
      value === undefined ? [] : (Array.isArray(value) ? value : [value]).map((item) => `${name}: ${item}`),
    )
    upstream.write(`${request.method} ${url.pathname}${url.search} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`)
    if (head.length) upstream.write(head)
    upstream.pipe(socket)
    socket.pipe(upstream)
  })
  upstream.on("error", () => socket.destroy())
  socket.on("error", () => upstream.destroy())
  socket.on("close", () => upstream.destroy())
  upstream.on("close", () => socket.destroy())
}

function send(response: ServerResponse, status: number, type: string, body: string | Buffer) {
  response.writeHead(status, {
    "content-type": type,
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  })
  response.end(body)
}
