import { ViewColumn, commands, window, type Webview, type WebviewPanel, type WebviewView } from "vscode"
import type { HostMessage, PageMessage, SetupState } from "../shared/protocol"
import type { Surface } from "./assets-server"
import { webviewHtml } from "../shared/webview-html"

/** The editor-tab panel's view type. The extension registers a serializer for it, so the tab returns with the window. */
export const PANEL_VIEW_TYPE = "opencode"

export class WebviewHost {
  private view: WebviewView | undefined
  private panel: WebviewPanel | undefined
  private readonly wired = new WeakSet<Webview>()
  private wantsSetup = false

  constructor(
    private readonly input: {
      /** URL a surface's iframe loads: the local asset server, with the server, theme and folder in the query. */
      frame: (surface: Surface) => Promise<string>
      /** Whether a server is configured; without one the page opens the server form. */
      connected: () => Promise<boolean>
      setup: () => Promise<SetupState>
      /** Saves the server form; `error` keeps the form open with the reason. */
      save: (input: { serverUrl: string; password?: string }) => Promise<{ error?: string }>
      message: (message: HostMessage) => void
    },
  ) {}

  resolve(view: WebviewView) {
    // Without scripts the page can neither load the frame nor show the server form.
    view.webview.options = { enableScripts: true }
    this.view = view
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined
    })
    void this.attach(view.webview)
  }

  reveal() {
    return commands.executeCommand("opencode.sidebar.focus")
  }

  /** Whether a surface is on screen, so a notification about it would repeat what the user sees. */
  visible(surface: Surface) {
    return surface === "sidebar" ? !!this.view?.visible : !!this.panel?.visible
  }

  /** Brings a surface to the front: the sidebar view, or the editor tab. */
  show(surface: Surface) {
    if (surface === "panel" && this.panel) return this.panel.reveal()
    return this.reveal()
  }

  async openInEditor() {
    if (this.panel) return this.panel.reveal()

    const panel = window.createWebviewPanel(
      PANEL_VIEW_TYPE,
      "OpenCode",
      { viewColumn: ViewColumn.Active, preserveFocus: true },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      },
    )

    await this.adopt(panel)
  }

  /** Takes over a panel VS Code restored, so the tab a user moved opencode to comes back with the window. */
  async adopt(panel: WebviewPanel) {
    this.panel = panel
    panel.onDidDispose(() => {
      if (this.panel === panel) this.panel = undefined
    })
    await this.attach(panel.webview)
  }

  reload() {
    if (this.view) void this.attach(this.view.webview)
    if (this.panel) void this.attach(this.panel.webview)
  }

  /** Opens the server form, including when the view was not created yet. */
  async configure() {
    this.wantsSetup = true
    await this.reveal()
    await this.flushSetup()
  }

  private async flushSetup() {
    if (!this.wantsSetup) return
    this.wantsSetup = false
    const state = await this.input.setup()
    void this.view?.webview.postMessage({ type: "opencode/setup", ...state } satisfies PageMessage)
    void this.panel?.webview.postMessage({ type: "opencode/setup", ...state } satisfies PageMessage)
  }

  private async attach(webview: Webview) {
    if (!this.wired.has(webview)) {
      this.wired.add(webview)
      webview.onDidReceiveMessage((message: HostMessage) => void this.receive(webview, message))
    }

    const surface: Surface = webview === this.view?.webview ? "sidebar" : "panel"
    try {
      webview.html = webviewHtml(await this.input.frame(surface), surface)
    } catch (cause) {
      webview.html = errorHtml(cause instanceof Error ? cause.message : String(cause))
      return
    }

    await this.flushSetup()
  }

  private async receive(webview: Webview, message: HostMessage) {
    if (message.type === "opencode/ready") {
      // Even with no server the GUI renders its own empty state, so "Hide" on the form is not a blank page.
      if (!(await this.input.connected())) {
        this.wantsSetup = false
        await webview.postMessage({ type: "opencode/setup", ...(await this.input.setup()) } satisfies PageMessage)
      }
      return
    }

    if (message.type === "opencode/saveServer") {
      const result = await this.input.save(message)
      if (result.error) {
        await webview.postMessage({
          type: "opencode/setup",
          serverUrl: message.serverUrl,
          hasPassword: false,
          error: result.error,
        } satisfies PageMessage)
        return
      }
      this.reload()
      return
    }

    this.input.message(message)
  }
}

function errorHtml(message: string) {
  return `<!doctype html><html><body style="font-family: sans-serif; padding: 16px; color: #ccc; background: #1e1e1e">
<p>OpenCode GUI is not built.</p>
<pre>${escape(message)}</pre>
<p>Run <code>bun script/build.ts</code> at the repository root.</p>
</body></html>`
}

function escape(value: string) {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char)
}
